import { useEffect, useRef } from "react";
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
  savedPresetName: string | null;
  startError: string | null;
  onDismissStartError: () => void;
  onResume: () => void;
  onEnterResumeMode?: () => void;
  onOpenSaveRecipe: () => void;
  onReset: () => void;
  onBackToReview: () => void;
}

function getStepLabel(stepName: string, lang: Language): string {
  const key = `step.${stepName}` as UiKey;
  const translated = getUiText(key, lang);
  return translated === key ? stepName : translated;
}

function isSafeHttpsUrl(url: string | null): url is string {
  return Boolean(url && url.startsWith("https://"));
}

export function ConsoleDrawer({
  lang,
  expanded,
  onToggleExpand,
  isRunning,
  steps,
  consoleLines,
  result,
  savedPresetName,
  startError,
  onDismissStartError,
  onResume,
  onEnterResumeMode,
  onOpenSaveRecipe,
  onReset,
  onBackToReview,
}: ConsoleDrawerProps) {
  const consoleEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (expanded) {
      consoleEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [consoleLines, expanded]);

  const errorText = result?.error
    ? tError(result.error.code, lang, result.error.message)
    : null;
  const errorDetailText = result?.error
    ? formatErrorDetails(result.error.details)
    : null;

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

          {steps.length > 0 && (
            <div className="console-steps-inline">
              {steps.map((s) => (
                <span
                  key={s.step}
                  className={`step-pill step-${s.status}`}
                  title={`${s.step}: ${s.status}`}
                >
                  {s.status === "done"
                    ? "✓"
                    : s.status === "failed"
                    ? "✕"
                    : s.status === "skipped"
                    ? "–"
                    : s.status === "started"
                    ? "●"
                    : "○"}{" "}
                  {getStepLabel(s.step, lang)}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="console-drawer-right">
          {!isRunning && result && (
            <button
              type="button"
              className="console-bar-btn"
              onClick={onBackToReview}
            >
              {getUiText(
                result.ok ? "run.editAsNewProject" : "run.backToReview",
                lang
              )}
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
                [rib] Ready. Waiting for confirmation.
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
                    {isSafeHttpsUrl(result.repo_url) ? (
                      <a
                        href={result.repo_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="result-link"
                      >
                        {result.repo_url}
                      </a>
                    ) : (
                      <span className="mono-inline">{result.repo_url}</span>
                    )}
                  </div>
                )}
                {result.local_image && (
                  <div>
                    <span className="muted-tag">
                      {getUiText("run.localImage", lang)}:
                    </span>{" "}
                    <span className="mono-inline">{result.local_image}</span>
                  </div>
                )}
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

              <div className="console-result-actions">
                {result.ok ? (
                  <>
                    <button
                      type="button"
                      className={
                        savedPresetName
                          ? "btn-saved-muted btn-sm"
                          : "btn-primary btn-sm"
                      }
                      disabled={Boolean(savedPresetName)}
                      onClick={onOpenSaveRecipe}
                    >
                      {savedPresetName
                        ? getUiText("run.savedPresetBtn", lang, {
                            name: savedPresetName,
                          })
                        : getUiText("run.saveRecipeBtn", lang)}
                    </button>
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={onReset}
                    >
                      {getUiText("run.newProjectBtn", lang)}
                    </button>
                  </>
                ) : (
                  <>
                    {result.can_resume && result.failed_step && (
                      <button
                        type="button"
                        className="btn-primary btn-sm"
                        onClick={onResume}
                      >
                        {getUiText("run.resumeBtn", lang, {
                          step: getStepLabel(result.failed_step, lang),
                        })}
                      </button>
                    )}
                    {result.can_resume &&
                      result.failed_step === "push_docker_image" &&
                      onEnterResumeMode && (
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={onEnterResumeMode}
                        >
                          {getUiText("run.viewChangeInputsBtn", lang)}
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
          )}
        </div>
      )}
      </footer>
    </div>
  );
}
