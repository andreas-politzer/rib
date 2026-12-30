import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { registerDialogEscape } from "../engine/dialogEscape";
import { deleteNameMatches, deleteWarnings } from "../engine/deleteProjectLogic";
import { getUiText, type UiKey } from "../i18n/uiStrings";
import type {
  Language,
  ProjectDeleteBlockedReason,
  ProjectDeletePreviewResponse,
  ProjectEntry,
} from "../types/contract";

interface DeleteProjectModalProps {
  lang: Language;
  project: ProjectEntry;
  onFetchPreview: (
    project: ProjectEntry
  ) => Promise<ProjectDeletePreviewResponse>;
  /** Moves the folder to the trash; throws the engine error if that did not work. */
  onConfirm: (project: ProjectEntry, confirmName: string) => Promise<void>;
  /** Called when the list has to be read again (after success or a vanished project). */
  onListChanged: () => void;
  onClose: () => void;
}

interface FailureLike {
  code?: string;
  message?: string;
  details?: unknown;
}

function failureText(err: FailureLike, lang: Language): string {
  if (err.code === "delete_blocked") {
    const reason =
      err.details && typeof err.details === "object"
        ? (err.details as { reason?: unknown }).reason
        : undefined;
    if (typeof reason === "string") {
      return getUiText(`deleteProject.blocked.${reason}` as UiKey, lang);
    }
  }
  if (
    err.code === "name_mismatch" ||
    err.code === "trash_failed" ||
    err.code === "trash_uncertain" ||
    err.code === "project_not_found"
  ) {
    return getUiText(`deleteProject.error.${err.code}` as UiKey, lang);
  }
  return err.message || getUiText("deleteProject.previewFailed", lang);
}

export function DeleteProjectModal({
  lang,
  project,
  onFetchPreview,
  onConfirm,
  onListChanged,
  onClose,
}: DeleteProjectModalProps) {
  const [preview, setPreview] = useState<ProjectDeletePreviewResponse | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [running, setRunning] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(
    () => registerDialogEscape(() => !running, onClose),
    [running, onClose]
  );

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await onFetchPreview(project);
        if (alive) setPreview(res);
      } catch (err) {
        const e = err as FailureLike;
        if (alive) setProblem(failureText(e, lang));
        if (e.code === "project_not_found") onListChanged();
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
    // The check runs once per opening of the dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const blocked: ProjectDeleteBlockedReason | null = preview?.blocked ?? null;
  const canConfirm =
    !!preview && !blocked && !running && deleteNameMatches(typed, preview.name);

  const confirm = async () => {
    if (!preview || !canConfirm) return;
    setRunning(true);
    setProblem(null);
    try {
      await onConfirm(project, typed);
      onListChanged();
      onClose();
    } catch (err) {
      const e = err as FailureLike;
      setProblem(failureText(e, lang));
      if (e.code === "trash_uncertain" || e.code === "project_not_found") {
        onListChanged();
      }
      setRunning(false);
    }
  };

  return createPortal(
    <div
      className="modal-backdrop"
      onClick={() => {
        if (!running) onClose();
      }}
    >
      <div
        className="modal-card refit-modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-project-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="delete-project-modal-title" className="modal-title">
            {getUiText("deleteProject.title", lang, { name: project.name })}
          </h2>
        </div>

        <div className="modal-body refit-modal-body">
          {loading && (
            <p className="docker-upload-loading">
              {getUiText("deleteProject.loading", lang)}
            </p>
          )}

          {preview && (
            <>
              <p>{getUiText("deleteProject.intro", lang)}</p>
              <p>
                <strong>{getUiText("deleteProject.pathLabel", lang)}:</strong>{" "}
                <code>{preview.display_path}</code>
              </p>

              {blocked ? (
                <p role="alert" className="danger-text">
                  {getUiText(`deleteProject.blocked.${blocked}` as UiKey, lang)}
                </p>
              ) : (
                <>
                  <div className="docker-upload-notes">
                    {deleteWarnings(preview.git).map((line) => (
                      <p
                        key={line.key}
                        className={line.warn ? "danger-text" : undefined}
                      >
                        {getUiText(line.key, lang, { count: line.count ?? 0 })}
                      </p>
                    ))}
                    <p>{getUiText("deleteProject.untouched", lang)}</p>
                  </div>
                  <label className="field">
                    <span className="field-label">
                      {getUiText("deleteProject.confirmLabel", lang, {
                        name: preview.name,
                      })}
                    </span>
                  <input
                    ref={inputRef}
                    type="text"
                    className="input"
                    autoCapitalize="off"
                    autoCorrect="off"
                    value={typed}
                    disabled={running}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => setTyped(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void confirm();
                    }}
                  />
                  </label>
                </>
              )}
            </>
          )}

          {problem && (
            <p role="alert" className="danger-text">
              {problem}
            </p>
          )}
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn-secondary btn-sm"
            disabled={running}
            onClick={onClose}
          >
            {getUiText("deleteProject.closeBtn", lang)}
          </button>
          {preview && !blocked && (
            <button
              type="button"
              className="btn-primary btn-sm"
              disabled={!canConfirm}
              onClick={() => void confirm()}
            >
              {running
                ? getUiText("deleteProject.runningBtn", lang)
                : getUiText("deleteProject.confirmBtn", lang)}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
