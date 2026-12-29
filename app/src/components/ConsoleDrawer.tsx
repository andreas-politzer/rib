import { useEffect, useRef, useState } from "react";
import {
  buildDesktopStartCommand,
  buildPostgresStartCommand,
} from "../engine/ecosystems";
import { copyTextToClipboard, isSafeGithubUrl } from "../engine/projectsLogic";
import { getRefitStepLabelKey, type RefitRunKind } from "../engine/refitLogic";
import { REOPENABLE_STEPS } from "../engine/reopenSteps";
import { isTauriRuntime, openExternalLink } from "../engine/tauriBridge";
import { formatErrorDetails, tError } from "../i18n/translate";
import { getUiText, type UiKey } from "../i18n/uiStrings";
import type { Language, RunResult, StepItem } from "../types/contract";

export interface ConsoleLine {
  id: string;
  step: string;
  stream: "stdout" | "stderr" | "system" | "error";
  text: string;
}

interface ConsoleDrawerProps {
  lang: Language;
  expanded: boolean;
  onToggleExpand: () => void;
  isRunning: boolean;
  steps: StepItem[];
  consoleLines: ConsoleLine[];
  result: RunResult | null;
  startError: string | null;
  idleText?: string;
  refitRunKind?: RefitRunKind;
  desktopStartHint?: { inFrontendSubdir: boolean } | null;
  postgresStartHint?: boolean;
  showDockerHubResumeField?: boolean;
  dockerHubResumeValue?: string;
  dockerHubResumeError?: string | null;
  onChangeDockerHubResume?: (value: string) => void;
  onDismissStartError: () => void;
  onResume: () => void;
  onResumeWithDockerHub?: () => void;
  onReopenDraft?: () => void;
  onReset: () => void;
  onBackToReview: () => void;
}

function formatElapsed(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
}

function getStepLabel(
  stepName: string,
  lang: Language,
  refitRunKind: RefitRunKind = null
): string {
  const key = getRefitStepLabelKey(stepName, refitRunKind) as UiKey;
  const translated = getUiText(key, lang);
  return translated === key ? stepName : translated;
}

export function getQuietHintKey(stepName: string | null | undefined): UiKey {
  switch (stepName) {
    case "install_packages":
      return "run.quietHint.install_packages";
    case "install_frontend":
      return "run.quietHint.install_frontend";
    case "verify_project":
    case "verify_frontend":
    case "run_checks":
      return "run.quietHint.verify";
    case "verify_desktop":
      return "run.quietHint.desktop";
    case "build_docker_image":
    case "push_docker_image":
      return "run.quietHint.docker";
    default:
      return "run.quietHint";
  }
}

export function ConsoleDrawer({
  lang,
  expanded,
  onToggleExpand,
  isRunning,
  steps,
  consoleLines,
  result,
  startError,
  idleText,
  refitRunKind = null,
  desktopStartHint = null,
  postgresStartHint = false,
  showDockerHubResumeField = false,
  dockerHubResumeValue = "",
  dockerHubResumeError = null,
  onChangeDockerHubResume,
  onDismissStartError,
  onResume,
  onResumeWithDockerHub,
  onReopenDraft,
  onReset,
  onBackToReview,
}: ConsoleDrawerProps) {
  const consoleEndRef = useRef<HTMLDivElement | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [showQuietHint, setShowQuietHint] = useState(false);
  const [repoLinkError, setRepoLinkError] = useState(false);
  const [desktopCmdCopied, setDesktopCmdCopied] = useState(false);
  const [desktopCmdCopyFailed, setDesktopCmdCopyFailed] = useState(false);
  const [postgresCmdCopied, setPostgresCmdCopied] = useState(false);
  const [postgresCmdCopyFailed, setPostgresCmdCopyFailed] = useState(false);
  const lastOutputAtRef = useRef<number>(Date.now());
  const prevLineCountRef = useRef<number>(consoleLines.length);

  // Elapsed timer + 10-second quiet-output detection while running
  useEffect(() => {
    if (!isRunning) {
      setElapsedSeconds(0);
      setShowQuietHint(false);
      return;
    }
    const startedAt = Date.now();
    lastOutputAtRef.current = startedAt;
    prevLineCountRef.current = consoleLines.length;
    setElapsedSeconds(0);
    setShowQuietHint(false);

    const timer = window.setInterval(() => {
      const now = Date.now();
      setElapsedSeconds(Math.floor((now - startedAt) / 1000));
      if (now - lastOutputAtRef.current >= 10_000) {
        setShowQuietHint(true);
      }
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRunning]);

  // Reset quiet-output timer whenever a new console line arrives
  useEffect(() => {
    if (consoleLines.length !== prevLineCountRef.current) {
      prevLineCountRef.current = consoleLines.length;
      lastOutputAtRef.current = Date.now();
      setShowQuietHint(false);
    }
  }, [consoleLines.length]);

  useEffect(() => {
    if (expanded) {
      consoleEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [consoleLines, showQuietHint, expanded]);

  useEffect(() => {
    setRepoLinkError(false);
  }, [result?.repo_url]);

  const errorText = result?.error
    ? tError(result.error.code, lang, result.error.message)
    : null;
  const errorDetailText = result?.error
    ? formatErrorDetails(result.error.details)
    : null;

  const activeStepName =
    steps.find((s) => s.status === "started")?.step ?? null;
  const quietHintKey = getQuietHintKey(activeStepName);

  const statusTag = isRunning
    ? "LIVE"
    : result
    ? result.ok
      ? "DONE"
      : "PAUSED"
    : "IDLE";

  return (
    <div className="console-wrapper">
      {startError && (
        <div className="start-error-banner" role="alert">
          <div className="start-error-text">{startError}</div>
          <div className="start-error-actions">
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={onReset}
            >
              {getUiText("run.newProjectBtn", lang)}
            </button>
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={onDismissStartError}
            >
              ×
            </button>
          </div>
        </div>
      )}
      <footer
        className={`console-drawer ${expanded ? "is-expanded" : "is-collapsed"}`}
      >
      <div className="console-drawer-bar">
        <div className="console-drawer-left">
          <span className={`console-led state-${statusTag.toLowerCase()}`} />
          <span className="console-drawer-title">
            {getUiText("run.consoleTitle", lang)}
          </span>
          <span className="console-drawer-state">{statusTag}</span>
          {isRunning && (
            <span className="console-elapsed">
              <span className="console-spinner" aria-hidden="true" />
              {getUiText("run.elapsed", lang, {
                time: formatElapsed(elapsedSeconds),
              })}
            </span>
          )}

          {steps.length > 0 && (
            <div className="console-steps-inline">
              {steps.map((s) => (
                <span
                  key={s.step}
                  className={`step-pill step-${s.status}`}
                  title={`${s.step}: ${s.status}`}
                >
                  {s.status === "started" ? (
                    <span className="console-spinner" aria-hidden="true" />
                  ) : s.status === "done" ? (
                    "✓"
                  ) : s.status === "failed" ? (
                    "✕"
                  ) : s.status === "skipped" ? (
                    "–"
                  ) : (
                    "○"
                  )}{" "}
                  {getStepLabel(s.step, lang, refitRunKind)}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="console-drawer-right">
          {!isRunning && result && !result.ok && (
            <button
              type="button"
              className="console-bar-btn"
              onClick={onBackToReview}
            >
              {getUiText("run.backToReview", lang)}
            </button>
          )}
          <button
            type="button"
            className="console-bar-btn"
            onClick={onToggleExpand}
          >
            {expanded
              ? `▾ ${getUiText("run.collapse", lang)}`
              : `▴ ${getUiText("run.expand", lang)}`}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="console-drawer-content">
          <div className="console-stream" role="log" aria-live="polite">
            {consoleLines.length === 0 ? (
              <div className="console-line stream-system">
                {idleText ?? "[rib] Ready. Waiting for confirmation."}
              </div>
            ) : (
              consoleLines.map((line) => (
                <div
                  key={line.id}
                  className={`console-line stream-${line.stream}`}
                >
                  <span className="console-step">[{line.step}]</span>{" "}
                  <span>{line.text}</span>
                </div>
              ))
            )}
            {isRunning && showQuietHint && (
              <div className="console-line stream-quiet" role="status">
                [rib] {getUiText(quietHintKey, lang)}
              </div>
            )}
            <div ref={consoleEndRef} />
          </div>

          {!isRunning && result && (
            <div className="console-result-pane">
              <div className="console-result-body">
                <div className="console-result-head">
                  <strong>
                    {result.ok
                      ? getUiText("run.successTitle", lang)
                      : getUiText("run.partialTitle", lang)}
                  </strong>
                </div>

                {errorText && (
                  <div className="console-error-msg" role="alert">
                    <div>{errorText}</div>
                    {errorDetailText && (
                      <div className="console-error-detail">
                        {errorDetailText}
                      </div>
                    )}
                  </div>
                )}

                {result.warnings && result.warnings.length > 0 && (
                  <div className="console-warnings" role="status">
                    {result.warnings.map((w, idx) => (
                      <div key={`${idx}-${w}`} className="console-warning-line">
                        {w}
                      </div>
                    ))}
                  </div>
                )}

                <div className="console-result-meta">
                {result.ok && desktopStartHint && result.project_path && (() => {
                  const desktopCmd = buildDesktopStartCommand(
                    result.project_path,
                    desktopStartHint.inFrontendSubdir
                  );
                  return (
                    <div className="console-desktop-start-box">
                      <span className="muted-tag">
                        {getUiText("run.desktopStartTitle", lang)}:
                      </span>
                      <div className="publish-cmd-row">
                        <code className="mono-inline">{desktopCmd}</code>
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          onClick={() => {
                            void copyTextToClipboard(desktopCmd).then((ok) => {
                              if (ok) {
                                setDesktopCmdCopyFailed(false);
                                setDesktopCmdCopied(true);
                                window.setTimeout(
                                  () => setDesktopCmdCopied(false),
                                  1800
                                );
                              } else {
                                setDesktopCmdCopied(false);
                                setDesktopCmdCopyFailed(true);
                              }
                            });
                          }}
                        >
                          {getUiText(
                            desktopCmdCopied
                              ? "publish.copiedBtn"
                              : "publish.copyBtn",
                            lang
                          )}
                        </button>
                      </div>
                      {desktopCmdCopyFailed && (
                        <p className="refit-warning-note" role="alert">
                          {getUiText("publish.copyFailedNote", lang)}
                        </p>
                      )}
                    </div>
                  );
                })()}
                {result.ok && postgresStartHint && result.project_path && (() => {
                  const postgresCmd = buildPostgresStartCommand(
                    result.project_path
                  );
                  return (
                    <div className="console-desktop-start-box">
                      <span className="muted-tag">
                        {getUiText("run.postgresStartTitle", lang)}:
                      </span>
                      <div className="publish-cmd-row">
                        <code className="mono-inline">{postgresCmd}</code>
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          onClick={() => {
                            void copyTextToClipboard(postgresCmd).then((ok) => {
                              if (ok) {
                                setPostgresCmdCopyFailed(false);
                                setPostgresCmdCopied(true);
                                window.setTimeout(
                                  () => setPostgresCmdCopied(false),
                                  1800
                                );
                              } else {
                                setPostgresCmdCopied(false);
                                setPostgresCmdCopyFailed(true);
                              }
                            });
                          }}
                        >
                          {getUiText(
                            postgresCmdCopied
                              ? "publish.copiedBtn"
                              : "publish.copyBtn",
                            lang
                          )}
                        </button>
                      </div>
                      {postgresCmdCopyFailed && (
                        <p className="refit-warning-note" role="alert">
                          {getUiText("publish.copyFailedNote", lang)}
                        </p>
                      )}
                    </div>
                  );
                })()}
                <div>
                  <span className="muted-tag">
                    {getUiText("run.projectPath", lang)}:
                  </span>{" "}
                  <span className="mono-inline">{result.project_path}</span>
                </div>
                {result.repo_url && (
                  <div>
                    <span className="muted-tag">
                      {getUiText("run.repoUrl", lang)}:
                    </span>{" "}
                    {isSafeGithubUrl(result.repo_url) ? (
                      <>
                        <a
                          href={result.repo_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(event) => {
                            if (isTauriRuntime()) {
                              event.preventDefault();
                              setRepoLinkError(false);
                              void openExternalLink(
                                result.repo_url as string
                              ).catch(() => {
                                setRepoLinkError(true);
                              });
                            }
                          }}
                          className="result-link"
                        >
                          {result.repo_url}
                        </a>
                        {repoLinkError && (
                          <span className="console-link-error" role="alert">
                            {" "}
                            {getUiText("link.openFailed", lang)}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="mono-inline">{result.repo_url}</span>
                    )}
                  </div>
                )}
                {(() => {
                  const localImages =
                    Array.isArray(result.local_images) &&
                    result.local_images.length > 0
                      ? result.local_images
                      : result.local_image
                        ? [result.local_image]
                        : [];
                  if (localImages.length === 0) return null;
                  return (
                    <div className="console-image-refs">
                      <span className="muted-tag">
                        {getUiText(
                          localImages.length > 1
                            ? "run.localImages"
                            : "run.localImage",
                          lang
                        )}
                        :
                      </span>
                      <div className="console-image-ref-list">
                        {localImages.map((img) => (
                          <div key={img} className="mono-inline">
                            {img}
                          </div>
                        ))}
                        {localImages.length > 1 && (
                          <div className="muted-text">
                            {getUiText("run.twoImagesHint", lang)}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}
                {(() => {
                  const refs =
                    Array.isArray(result.image_refs) &&
                    result.image_refs.length > 0
                      ? result.image_refs
                      : result.image_ref
                        ? [result.image_ref]
                        : [];
                  if (refs.length === 0) return null;
                  return (
                    <div className="console-image-refs">
                      <span className="muted-tag">
                        {getUiText("run.pushedImages", lang)}:
                      </span>
                      <div className="console-image-ref-list">
                        {refs.map((ref) => (
                          <div key={ref} className="mono-inline">
                            {ref}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
                </div>
              </div>

              <div className="console-result-footer">
                {!result.ok &&
                  result.can_resume &&
                  showDockerHubResumeField && (
                    <label className="console-resume-hub-field">
                      <span className="console-resume-hub-label">
                        {getUiText("sec4.dockerHubUser", lang)}
                      </span>
                      <input
                        type="text"
                        className={`input mono-inline console-resume-hub-input ${
                          dockerHubResumeError ? "is-input-error" : ""
                        }`}
                        autoCapitalize="off"
                        autoCorrect="off"
                        spellCheck={false}
                        value={dockerHubResumeValue}
                        placeholder={getUiText(
                          "sec4.dockerHubUserPlaceholder",
                          lang
                        )}
                        onChange={(e) =>
                          onChangeDockerHubResume?.(e.target.value)
                        }
                      />
                      {dockerHubResumeError && (
                        <div className="field-inline-error" role="alert">
                          {dockerHubResumeError}
                        </div>
                      )}
                    </label>
                  )}

                <div className="console-result-actions">
                  {result.ok ? null : (
                    <>
                      {result.can_resume &&
                        result.failed_step &&
                        REOPENABLE_STEPS.has(result.failed_step) &&
                        onReopenDraft && (
                          <button
                            type="button"
                            className="btn-primary btn-sm"
                            onClick={onReopenDraft}
                          >
                            {getUiText("run.backToInputsBtn", lang)}
                          </button>
                        )}
                      {result.can_resume && result.failed_step && (
                        <button
                          type="button"
                          className={
                            REOPENABLE_STEPS.has(result.failed_step) &&
                            onReopenDraft
                              ? "btn-secondary btn-sm"
                              : "btn-primary btn-sm"
                          }
                          onClick={
                            showDockerHubResumeField && onResumeWithDockerHub
                              ? onResumeWithDockerHub
                              : onResume
                          }
                        >
                          {getUiText("run.resumeBtn", lang, {
                            step: getStepLabel(result.failed_step, lang),
                          })}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={onReset}
                      >
                        {getUiText("run.newProjectBtn", lang)}
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
      </footer>
    </div>
  );
}
