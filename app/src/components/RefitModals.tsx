import { useEffect, useRef, useState } from "react";
import {
  canConfirmAddition,
  getAddModalDisplayMode,
  getRefitReasonKey,
  getSkipReasonKey,
  groupDiffFiles,
  isDiffClean,
} from "../engine/refitLogic";
import { getUiText, type UiKey } from "../i18n/uiStrings";
import type {
  AddToProjectResponse,
  Language,
  ProjectAdditionPreviewResponse,
  ProjectEntry,
  ProjectTemplateDiffResponse,
  RefitOption,
} from "../types/contract";

interface TemplateDiffModalProps {
  lang: Language;
  project: ProjectEntry;
  loading: boolean;
  diff: ProjectTemplateDiffResponse | null;
  errorMessage: string | null;
  onOpenAddOptions: () => void;
  onClose: () => void;
}

export function TemplateDiffModal({
  lang,
  project,
  loading,
  diff,
  errorMessage,
  onOpenAddOptions,
  onClose,
}: TemplateDiffModalProps) {
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const groups = diff ? groupDiffFiles(diff.files) : [];
  const clean = diff ? isDiffClean(diff) : false;
  const diffCount = diff ? diff.files.length : 0;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="diff-modal-title"
    >
      <div className="modal-card refit-modal-card">
        <div className="modal-header">
          <h2 id="diff-modal-title" className="modal-title">
            {getUiText("diff.title", lang, { name: project.name })}
          </h2>
          <button
            type="button"
            className="link-btn refit-modal-close"
            aria-label={getUiText("diff.close", lang)}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="modal-body refit-modal-body">
          {loading ? (
            <p className="refit-muted-note">{getUiText("diff.loading", lang)}</p>
          ) : errorMessage ? (
            <div className="blocking-banner" role="alert">
              {errorMessage}
            </div>
          ) : diff ? (
            <>
              <div className="refit-meta-strip">
                <span className="mono-inline">
                  {getUiText("diff.revisionLabel", lang, {
                    project:
                      diff.template_revision.project ??
                      getUiText("diff.revisionUnknown", lang),
                    current: diff.template_revision.current,
                  })}
                </span>
                <span className="refit-counts-pill">
                  {getUiText("diff.countsSummary", lang, {
                    same: diff.counts.same,
                    different: diffCount,
                  })}
                </span>
              </div>

              {clean ? (
                <div className="refit-clean-banner" role="status">
                  {getUiText("diff.cleanMessage", lang)}
                </div>
              ) : (
                <div className="refit-diff-groups">
                  {groups.map((group) => (
                    <div key={group.state} className="refit-diff-group">
                      <h3 className="refit-group-heading">
                        {getUiText(`diff.state.${group.state}` as UiKey, lang)}{" "}
                        <span className="refit-group-count">
                          ({group.files.length})
                        </span>
                      </h3>
                      <ul className="refit-file-list">
                        {group.files.map((item) => (
                          <li
                            key={item.path}
                            className="refit-file-item mono-inline"
                          >
                            {item.path}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}

              <p className="refit-muted-note">
                {getUiText("diff.ownFilesNote", lang)}
              </p>

              {diff.not_compared.length > 0 && (
                <div className="refit-not-compared-box">
                  <h3 className="refit-group-heading">
                    {getUiText("diff.notComparedTitle", lang, {
                      count: diff.not_compared.length,
                    })}
                  </h3>
                  <p className="refit-muted-note">
                    {getUiText("diff.notComparedNote", lang)}
                  </p>
                  <ul className="refit-file-list">
                    {diff.not_compared.map((path) => (
                      <li key={path} className="refit-file-item mono-inline">
                        {path}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : null}
        </div>

        <div className="modal-footer">
          {project.manifest_state === "ok" && !loading && !errorMessage && (
            <button
              type="button"
              className="btn-secondary"
              onClick={onOpenAddOptions}
            >
              {getUiText("diff.openAddOptions", lang)}
            </button>
          )}
          <button type="button" className="btn-primary" onClick={onClose}>
            {getUiText("diff.close", lang)}
          </button>
        </div>
      </div>
    </div>
  );
}

interface AddToProjectModalProps {
  lang: Language;
  project: ProjectEntry;
  running: boolean;
  result: AddToProjectResponse | null;
  runError: string | null;
  onFetchPreview: (
    project: ProjectEntry,
    options: RefitOption[],
    withoutGit: boolean
  ) => Promise<ProjectAdditionPreviewResponse>;
  onConfirm: (
    project: ProjectEntry,
    options: RefitOption[],
    withoutGit: boolean
  ) => Promise<void>;
  onClose: () => void;
}

export function AddToProjectModal({
  lang,
  project,
  running,
  result,
  runError,
  onFetchPreview,
  onConfirm,
  onClose,
}: AddToProjectModalProps) {
  const [preview, setPreview] = useState<ProjectAdditionPreviewResponse | null>(
    null
  );
  const [previewLoading, setPreviewLoading] = useState(true);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [selectedOptions, setSelectedOptions] = useState<RefitOption[]>([]);
  const [withoutGitConfirmed, setWithoutGitConfirmed] = useState(false);

  const previewReqIdRef = useRef(0);
  const onFetchPreviewRef = useRef(onFetchPreview);
  onFetchPreviewRef.current = onFetchPreview;

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !running) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, running]);

  useEffect(() => {
    const reqId = ++previewReqIdRef.current;
    setPreviewLoading(true);
    setPreviewError(null);
    void onFetchPreviewRef
      .current(project, selectedOptions, withoutGitConfirmed)
      .then((res) => {
        if (reqId !== previewReqIdRef.current) return;
        setPreview(res);
      })
      .catch((err) => {
        if (reqId !== previewReqIdRef.current) return;
        const msg =
          err instanceof Error
            ? err.message
            : typeof err === "string"
              ? err
              : getUiText("refit.reason.git_unknown", lang);
        setPreviewError(msg);
      })
      .finally(() => {
        if (reqId !== previewReqIdRef.current) return;
        setPreviewLoading(false);
      });
  }, [project, selectedOptions, withoutGitConfirmed, lang]);

  function toggleOption(opt: RefitOption) {
    if (running || result) return;
    setSelectedOptions((prev) =>
      prev.includes(opt) ? prev.filter((item) => item !== opt) : [...prev, opt]
    );
  }

  const canConfirm = canConfirmAddition({
    preview,
    selectedOptions,
    withoutGitConfirmed,
    running: running || previewLoading,
  });

  const blockedReasonKey = getRefitReasonKey(preview?.blocked);
  const showWithoutGitToggle =
    preview !== null &&
    !result &&
    (preview.blocked === "not_a_repo" ||
      (!preview.git.is_repo && withoutGitConfirmed));
  const anyCheckFailed = Boolean(result?.checks.some((c) => !c.ok));
  const displayMode = getAddModalDisplayMode({
    running,
    hasResult: result !== null,
  });

  return (
    <div
      className={`modal-backdrop ${displayMode === "hidden" ? "is-hidden-while-running" : ""}`}
      role="dialog"
      aria-modal={displayMode === "hidden" ? undefined : "true"}
      aria-hidden={displayMode === "hidden" ? "true" : undefined}
      aria-labelledby="refit-modal-title"
    >
      <div className="modal-card refit-modal-card">
        <div className="modal-header">
          <h2 id="refit-modal-title" className="modal-title">
            {getUiText("refit.title", lang, { name: project.name })}
          </h2>
          <button
            type="button"
            className="link-btn refit-modal-close"
            disabled={running}
            aria-label={getUiText("refit.closeBtn", lang)}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="modal-body refit-modal-body">
          {result ? (
            <div className="refit-result-block">
              <div className="refit-clean-banner" role="status">
                <strong>{getUiText("refit.resultTitle", lang)}</strong>
                <div>
                  {result.branch
                    ? getUiText("refit.resultBranch", lang, {
                        branch: result.branch,
                        prev: result.previous_branch ?? "—",
                      })
                    : getUiText("refit.resultNoBranch", lang)}
                </div>
              </div>

              {result.added.length > 0 && (
                <div className="refit-diff-group">
                  <h3 className="refit-group-heading">
                    {getUiText("refit.resultAdded", lang, {
                      count: result.added.length,
                    })}
                  </h3>
                  <ul className="refit-file-list">
                    {result.added.map((path) => (
                      <li key={path} className="refit-file-item mono-inline">
                        {path}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {result.skipped.length > 0 && (
                <div className="refit-diff-group">
                  <h3 className="refit-group-heading">
                    {getUiText("refit.resultSkipped", lang, {
                      count: result.skipped.length,
                    })}
                  </h3>
                  <ul className="refit-file-list">
                    {result.skipped.map((item) => {
                      const skipKey = getSkipReasonKey(item.reason);
                      const reasonText = skipKey
                        ? getUiText(skipKey as UiKey, lang)
                        : item.reason;
                      return (
                        <li key={item.path} className="refit-file-item">
                          <span className="mono-inline">{item.path}</span> —{" "}
                          {reasonText}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {result.checks.length > 0 && (
                <div className="refit-diff-group">
                  <h3 className="refit-group-heading">
                    {getUiText("refit.resultChecks", lang)}
                  </h3>
                  <ul className="refit-check-list">
                    {result.checks.map((chk) => (
                      <li
                        key={chk.name}
                        className={`refit-check-item ${chk.ok ? "is-ok" : "is-failed"}`}
                      >
                        <span className="mono-inline">{chk.name}</span>:{" "}
                        {getUiText(
                          chk.ok ? "refit.checkOk" : "refit.checkFailed",
                          lang
                        )}
                      </li>
                    ))}
                  </ul>
                  {anyCheckFailed && (
                    <p className="refit-muted-note">
                      {getUiText("refit.checkFailedNote", lang)}
                    </p>
                  )}
                </div>
              )}

              <p className="refit-muted-note">
                {getUiText("refit.commitReminder", lang)}
              </p>
            </div>
          ) : (
            <>
              {runError && (
                <div className="blocking-banner" role="alert">
                  {runError}
                </div>
              )}

              {previewError && (
                <div className="blocking-banner" role="alert">
                  {previewError}
                </div>
              )}

              {previewLoading && !preview ? (
                <p className="refit-muted-note">
                  {getUiText("refit.loading", lang)}
                </p>
              ) : preview && preview.available.length === 0 ? (
                <p className="refit-muted-note">
                  {getUiText("refit.noneAvailable", lang)}
                </p>
              ) : preview ? (
                <>
                  <p className="refit-safety-note">
                    {getUiText("refit.safetyNote", lang)}
                  </p>

                  <div className="refit-options-section">
                    <div className="field-label">
                      {getUiText("refit.choosePrompt", lang)}
                    </div>
                    <div className="refit-options-list">
                      {preview.available.map((opt) => {
                        const checked = selectedOptions.includes(opt);
                        return (
                          <label
                            key={opt}
                            className={`toggle-card compact-card ${checked ? "is-checked" : ""}`}
                          >
                            <input
                              type="checkbox"
                              disabled={running}
                              checked={checked}
                              onChange={() => toggleOption(opt)}
                            />
                            <div>
                              <div className="toggle-title">
                                {getUiText(
                                  `refit.opt.${opt}.label` as UiKey,
                                  lang
                                )}
                              </div>
                              <div className="toggle-hint">
                                {getUiText(
                                  `refit.opt.${opt}.desc` as UiKey,
                                  lang
                                )}
                                {opt === "ci" && (
                                  <>
                                    {" "}
                                    {getUiText("refit.opt.ci.githubNote", lang)}
                                  </>
                                )}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {preview.blocked && (
                    <div className="blocking-banner" role="alert">
                      {blockedReasonKey
                        ? getUiText(blockedReasonKey as UiKey, lang)
                        : preview.blocked}
                    </div>
                  )}

                  {showWithoutGitToggle && (
                    <label className="toggle-card compact-card refit-without-git-box">
                      <input
                        type="checkbox"
                        disabled={running}
                        checked={withoutGitConfirmed}
                        onChange={(e) =>
                          setWithoutGitConfirmed(e.target.checked)
                        }
                      />
                      <div>
                        <div className="toggle-title">
                          {getUiText("refit.withoutGitConfirm", lang)}
                        </div>
                        <div className="toggle-hint">
                          {getUiText("refit.withoutGitNote", lang)}
                        </div>
                      </div>
                    </label>
                  )}

                  {previewLoading && selectedOptions.length > 0 && (
                    <p className="refit-muted-note">
                      {getUiText("refit.previewLoading", lang)}
                    </p>
                  )}

                  {selectedOptions.length > 0 && !previewLoading && (
                    <div className="refit-preview-details">
                      <div className="refit-meta-strip">
                        <span>
                          {preview.branch
                            ? getUiText("refit.branchPreview", lang, {
                                branch: preview.branch,
                              })
                            : getUiText("refit.branchNone", lang)}
                        </span>
                        {preview.checks.length > 0 && (
                          <span>
                            {getUiText("refit.checksPreview", lang, {
                              checks: preview.checks.join(", "),
                            })}
                          </span>
                        )}
                      </div>

                      {preview.would_add.length > 0 && (
                        <div className="refit-diff-group">
                          <h3 className="refit-group-heading">
                            {getUiText("refit.wouldAddTitle", lang, {
                              count: preview.would_add.length,
                            })}
                          </h3>
                          <ul className="refit-file-list">
                            {preview.would_add.map((path) => (
                              <li
                                key={path}
                                className="refit-file-item mono-inline"
                              >
                                {path}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {preview.would_skip.length > 0 && (
                        <div className="refit-diff-group">
                          <h3 className="refit-group-heading">
                            {getUiText("refit.wouldSkipTitle", lang, {
                              count: preview.would_skip.length,
                            })}
                          </h3>
                          <ul className="refit-file-list">
                            {preview.would_skip.map((item) => {
                              const skipKey = getSkipReasonKey(item.reason);
                              const reasonText = skipKey
                                ? getUiText(skipKey as UiKey, lang)
                                : item.reason;
                              return (
                                <li key={item.path} className="refit-file-item">
                                  <span className="mono-inline">
                                    {item.path}
                                  </span>{" "}
                                  — {reasonText}
                                </li>
                              );
                            })}
                          </ul>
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
          {result ? (
            <button type="button" className="btn-primary" onClick={onClose}>
              {getUiText("refit.closeBtn", lang)}
            </button>
          ) : (
            <>
              <button
                type="button"
                className="btn-secondary"
                disabled={running}
                onClick={onClose}
              >
                {getUiText("refit.cancelBtn", lang)}
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={!canConfirm}
                onClick={() =>
                  void onConfirm(project, selectedOptions, withoutGitConfirmed)
                }
              >
                {getUiText(
                  running ? "refit.runningBtn" : "refit.confirmBtn",
                  lang
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
