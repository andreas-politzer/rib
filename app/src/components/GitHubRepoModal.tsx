import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  buildCreateGithubRepoPayload,
  canConfirmCreateGithubRepo,
  copyTextToClipboard,
  getGithubBlockedReasonKey,
  getGithubDescriptionErrorKey,
  isSafeGithubUrl,
  isValidGithubRepoName,
} from "../engine/projectsLogic";
import { getAddModalDisplayMode } from "../engine/refitLogic";
import { isTauriRuntime, openExternalLink } from "../engine/tauriBridge";
import { getUiText, type UiKey } from "../i18n/uiStrings";
import type {
  CreateGithubRepoPayload,
  CreateGithubRepoResponse,
  GithubRepoVisibility,
  Language,
  ProjectEntry,
  ProjectGithubPreviewResponse,
} from "../types/contract";
import type { PublishRunError } from "./PublishModal";

interface GitHubRepoModalProps {
  lang: Language;
  project: ProjectEntry;
  running: boolean;
  result: CreateGithubRepoResponse | null;
  runError: PublishRunError | null;
  onFetchPreview: (
    project: ProjectEntry
  ) => Promise<ProjectGithubPreviewResponse>;
  onConfirmCreate: (
    project: ProjectEntry,
    payload: CreateGithubRepoPayload
  ) => Promise<void>;
  onOpenPush: (project: ProjectEntry) => void;
  onOpenLinkError: (message: string) => void;
  onClose: () => void;
}

const CMD_GH_AUTH_LOGIN = "gh auth login";

export function GitHubRepoModal({
  lang,
  project,
  running,
  result,
  runError,
  onFetchPreview,
  onConfirmCreate,
  onOpenPush,
  onOpenLinkError,
  onClose,
}: GitHubRepoModalProps) {
  const [preview, setPreview] = useState<ProjectGithubPreviewResponse | null>(
    null
  );
  const [previewLoading, setPreviewLoading] = useState<boolean>(true);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [repoName, setRepoName] = useState<string>("");
  const [visibility, setVisibility] = useState<GithubRepoVisibility>("private");
  const [confirmPublic, setConfirmPublic] = useState<boolean>(false);
  const [description, setDescription] = useState<string>("");
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  const [copyFailedCmd, setCopyFailedCmd] = useState<string | null>(null);
  const reqRef = useRef<number>(0);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !running) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, running]);

  const loadPreview = useCallback(
    (preserveInputs: boolean) => {
      const reqId = reqRef.current + 1;
      reqRef.current = reqId;
      setPreviewLoading(true);
      setPreviewError(null);
      onFetchPreview(project)
        .then((res) => {
          if (reqRef.current !== reqId) return;
          setPreview(res);
          if (!preserveInputs) {
            setRepoName(res.repo_name ?? "");
            setVisibility("private");
            setConfirmPublic(false);
            setDescription(res.description ?? "");
          }
          setPreviewLoading(false);
        })
        .catch((err) => {
          if (reqRef.current !== reqId) return;
          setPreviewError(err instanceof Error ? err.message : String(err));
          setPreviewLoading(false);
        });
    },
    [project, onFetchPreview]
  );

  useEffect(() => {
    loadPreview(false);
  }, [loadPreview]);

  useEffect(() => {
    if (runError?.code === "publish_blocked") {
      loadPreview(true);
    }
  }, [runError, loadPreview]);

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

  const nameValid = isValidGithubRepoName(repoName);
  const descriptionErrorKey = getGithubDescriptionErrorKey(description);
  const canCreate = canConfirmCreateGithubRepo({
    preview,
    repoName,
    visibility,
    confirmPublic,
    description,
    running: running || previewLoading,
  });
  const blockedKey = getGithubBlockedReasonKey(preview?.blocked);
  const displayMode = getAddModalDisplayMode({
    running,
    hasResult: result !== null,
  });

  return createPortal(
    <div
      className={`modal-backdrop ${displayMode === "hidden" ? "is-hidden-while-running" : ""}`}
      role="dialog"
      aria-modal={displayMode === "hidden" ? undefined : "true"}
      aria-hidden={displayMode === "hidden" ? "true" : undefined}
      aria-labelledby="github-repo-modal-title"
    >
      <div className="modal-card refit-modal-card">
        <div className="modal-header">
          <h2 id="github-repo-modal-title" className="modal-title">
            {getUiText("githubRepo.title", lang, { name: project.name })}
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
          {result ? (
            <div className="refit-result-block">
              <div className="refit-clean-banner" role="status">
                {getUiText("githubRepo.resultTitle", lang)}
              </div>
              {result.has_commits ? (
                <p className="refit-muted-note">
                  {getUiText("githubRepo.resultEmptyExplanation", lang)}
                </p>
              ) : (
                <p className="refit-muted-note">
                  {getUiText("githubRepo.resultNeedFirstCommit", lang)}
                </p>
              )}
              {isSafeGithubUrl(result.repo_url) && (
                <div>
                  <a
                    href={result.repo_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="result-link"
                    onClick={(event) => {
                      if (isTauriRuntime()) {
                        event.preventDefault();
                        void openExternalLink(result.repo_url as string).catch(
                          () => {
                            onOpenLinkError(getUiText("link.openFailed", lang));
                          }
                        );
                      }
                    }}
                  >
                    {getUiText("publish.openGithubBtn", lang)}
                  </a>
                </div>
              )}
            </div>
          ) : (
            <>
              {runError && (
                <div className="blocking-banner" role="alert">
                  <div>
                    {runError.code === "repo_name_taken"
                      ? getUiText("githubRepo.nameTakenNote", lang)
                      : runError.message}
                  </div>
                  {runError.output && runError.output.length > 0 && (
                    <div className="publish-output-wrap">
                      <div className="publish-output-label">
                        {getUiText("publish.outputHeading", lang)}
                      </div>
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
                  {getUiText("githubRepo.loading", lang)}
                </p>
              ) : preview ? (
                <>
                  {preview.blocked && (
                    <div className="blocking-banner" role="alert">
                      <div>
                        {blockedKey
                          ? getUiText(blockedKey as UiKey, lang)
                          : preview.blocked}
                      </div>
                      {preview.blocked === "gh_not_logged_in" && (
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
                    </div>
                  )}

                  {!preview.blocked && (
                    <div className="refit-result-block">
                      {!preview.has_commits && (
                        <div className="update-needs-install-banner" role="note">
                          {getUiText("githubRepo.noCommitsNote", lang)}
                        </div>
                      )}

                      <div className="publish-message-field">
                        <label
                          htmlFor="github-repo-name"
                          className="refit-group-heading"
                        >
                          {getUiText("githubRepo.nameLabel", lang)}
                        </label>
                        <input
                          id="github-repo-name"
                          type="text"
                          className="text-input"
                          maxLength={100}
                          disabled={running}
                          value={repoName}
                          onChange={(e) => setRepoName(e.target.value)}
                        />
                        {!nameValid && (
                          <p className="refit-warning-note" role="alert">
                            {getUiText("githubRepo.nameRule", lang)}
                          </p>
                        )}
                      </div>

                      <div className="publish-message-field">
                        <span className="refit-group-heading">
                          {getUiText("githubRepo.visibilityLabel", lang)}
                        </span>
                        <div className="github-visibility-row">
                          <label className="github-visibility-option">
                            <input
                              type="radio"
                              name="github-repo-visibility"
                              value="private"
                              disabled={running}
                              checked={visibility === "private"}
                              onChange={() => {
                                setVisibility("private");
                                setConfirmPublic(false);
                              }}
                            />
                            <span>
                              {getUiText("githubRepo.visibilityPrivate", lang)}
                            </span>
                          </label>
                          <label className="github-visibility-option">
                            <input
                              type="radio"
                              name="github-repo-visibility"
                              value="public"
                              disabled={running}
                              checked={visibility === "public"}
                              onChange={() => {
                                setVisibility("public");
                                setConfirmPublic(false);
                              }}
                            />
                            <span>
                              {getUiText("githubRepo.visibilityPublic", lang)}
                            </span>
                          </label>
                        </div>
                      </div>

                      {visibility === "public" && (
                        <div className="blocking-banner" role="alert">
                          <div>
                            {getUiText("githubRepo.publicWarning", lang)}
                          </div>
                          {preview.has_license === false && (
                            <div>
                              {getUiText("githubRepo.noLicenseNote", lang)}
                            </div>
                          )}
                          <label className="github-public-confirm-row">
                            <input
                              type="checkbox"
                              disabled={running}
                              checked={confirmPublic}
                              onChange={(e) =>
                                setConfirmPublic(e.target.checked)
                              }
                            />
                            <span>
                              {getUiText("githubRepo.publicConfirm", lang)}
                            </span>
                          </label>
                        </div>
                      )}

                      <div className="publish-message-field">
                        <label
                          htmlFor="github-repo-description"
                          className="refit-group-heading"
                        >
                          {getUiText("githubRepo.descriptionLabel", lang)}
                        </label>
                        <input
                          id="github-repo-description"
                          type="text"
                          className="text-input"
                          maxLength={350}
                          disabled={running}
                          value={description}
                          placeholder={getUiText(
                            "githubRepo.descriptionPlaceholder",
                            lang
                          )}
                          onChange={(e) => setDescription(e.target.value)}
                        />
                        {descriptionErrorKey && (
                          <p className="refit-warning-note" role="alert">
                            {getUiText(descriptionErrorKey, lang)}
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </>
              ) : null}
            </>
          )}
        </div>

        <div className="modal-footer">
          {result ? (
            <>
              {result.has_commits && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => onOpenPush(project)}
                >
                  {getUiText("githubRepo.resultOpenPush", lang)}
                </button>
              )}
              <button type="button" className="btn-primary" onClick={onClose}>
                {getUiText("publish.closeBtn", lang)}
              </button>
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
                disabled={!canCreate}
                onClick={() =>
                  void onConfirmCreate(
                    project,
                    buildCreateGithubRepoPayload({
                      path: project.path,
                      repoName,
                      visibility,
                      confirmPublic,
                      description,
                    })
                  )
                }
              >
                {getUiText(
                  running ? "githubRepo.creatingBtn" : "githubRepo.createBtn",
                  lang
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
