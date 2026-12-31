import { useEffect, useState } from "react";
import { resolveCatalogPackageName } from "../engine/packageSpec";
import {
  getConfirmShortcutLabel,
  isConfirmShortcutEvent,
} from "../engine/projectsLogic";
import { tEngine, tLabel } from "../i18n/translate";
import { getUiText } from "../i18n/uiStrings";
import type {
  AddOn,
  FrontendAddon,
  Language,
  ReviewItem,
  ReviewResponse,
} from "../types/contract";
import { FileTree } from "./FileTree";
import { ToolInstallCommand } from "./ToolInstallCommand";

interface ReviewPanelProps {
  review: ReviewResponse | null;
  emptyReason?: string | null;
  lang: Language;
  platform?: string | null;
  shortcutActive?: boolean;
  availableAddons?: AddOn[];
  availableFrontendAddons?: FrontendAddon[];
  isLocked: boolean;
  isCompleted?: boolean;
  forceBlocked?: boolean;
  reopenedAfterFolderCreated?: boolean;
  onRemoveFolder: (folder: string) => void;
  onApplyPackageSuggestion?: (unknownPackage: string, chosenName: string) => void;
  onApplyFrontendPackageSuggestion?: (
    unknownPackage: string,
    chosenName: string
  ) => void;
  onGenerate: () => void;
  onBackToReview: () => void;
  onNewProject?: () => void;
  onViewProject?: () => void;
  onOpenSaveRecipe?: () => void;
  savedPresetName?: string | null;
}

export function ReviewPanel({
  review,
  emptyReason,
  lang,
  platform = null,
  shortcutActive = false,
  availableAddons = [],
  availableFrontendAddons = [],
  isLocked,
  isCompleted = false,
  forceBlocked = false,
  reopenedAfterFolderCreated = false,
  onRemoveFolder,
  onApplyPackageSuggestion,
  onApplyFrontendPackageSuggestion,
  onGenerate,
  onBackToReview,
  onNewProject,
  onViewProject,
  onOpenSaveRecipe,
  savedPresetName = null,
}: ReviewPanelProps) {
  const [treeExpanded, setTreeExpanded] = useState(false);

  const canGenerateNow =
    !isLocked && Boolean(review) && Boolean(review?.can_generate) && !forceBlocked;

  useEffect(() => {
    if (!shortcutActive || !canGenerateNow) return;
    function onKeyDown(ev: KeyboardEvent) {
      if (isConfirmShortcutEvent(ev)) {
        ev.preventDefault();
        onGenerate();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [shortcutActive, canGenerateNow, onGenerate]);

  const shortcutLabel = getConfirmShortcutLabel(platform);

  const allAddonLabels = [...availableAddons, ...availableFrontendAddons];

  const blockingItemObj: ReviewItem | undefined =
    review && review.blocking_item
      ? review.items.find((i) => i.id === review.blocking_item)
      : undefined;

  const blockingText = blockingItemObj
    ? tEngine(
        blockingItemObj.key,
        blockingItemObj.params,
        lang,
        blockingItemObj.detail,
        allAddonLabels
      )
    : review?.blocking_message ?? null;

  function renderDidYouMeanChips(item: ReviewItem | undefined) {
    const isBackendPkg = item?.id === "packages";
    const isFrontendPkg = item?.id === "frontend_packages";
    const applyFn = isFrontendPkg
      ? onApplyFrontendPackageSuggestion
      : onApplyPackageSuggestion;
    if (
      isLocked ||
      !item ||
      (!isBackendPkg && !isFrontendPkg) ||
      !item.unknown_package ||
      !Array.isArray(item.did_you_mean) ||
      item.did_you_mean.length === 0 ||
      !applyFn
    ) {
      return null;
    }
    const unknownName = item.unknown_package;
    return (
      <div className="review-extra did-you-mean-row">
        <span className="did-you-mean-label">
          {getUiText("review.replaceWith", lang)}
        </span>
        {item.did_you_mean.map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            className="did-you-mean-chip mono-inline"
            onClick={() => applyFn(unknownName, suggestion)}
          >
            {suggestion}
          </button>
        ))}
      </div>
    );
  }

  return (
    <aside className="panel review-panel">
      <div className="review-header">
        <div>
          <h2 className="panel-title">{getUiText("review.title", lang)}</h2>
          <p className="panel-subtitle">
            {getUiText("review.subtitle", lang)}
          </p>
        </div>
      </div>

      <div className="review-scroll-body">
        {!review ? (
          <div className="review-empty-state">
            {emptyReason || getUiText("review.emptyPrompt", lang)}
          </div>
        ) : (
          <div className="review-list">
            {review.items.map((item) => {
            const label = tLabel(item.id, lang, item.label);
            const detail = tEngine(
              item.key,
              item.params,
              lang,
              item.detail,
              item.id === "frontend_addons"
                ? availableFrontendAddons
                : allAddonLabels
            );
            const isHighlighted = Boolean(item.highlight);
            const isNewParentInfo =
              item.id === "target" && item.key === "target.free_new_parent";

            return (
              <div
                key={item.id}
                className={`review-item status-${item.status} ${
                  isHighlighted ? "is-highlighted" : ""
                } ${isNewParentInfo ? "is-info-note" : ""}`}
              >
                <div className="review-item-row">
                  {isNewParentInfo ? (
                    <span className="info-icon-badge" aria-hidden="true">
                      i
                    </span>
                  ) : (
                    <span className={`status-dot status-${item.status}`} />
                  )}
                  <span className="review-item-label">{label}</span>
                  <span className="review-item-detail">
                    {isNewParentInfo && (
                      <strong className="info-note-prefix">
                        {getUiText("sec1.newFolderBadge", lang)}{" "}
                      </strong>
                    )}
                    {detail}
                  </span>
                  {isHighlighted && (
                    <span className="public-badge">
                      {getUiText("review.publicBadge", lang)}
                    </span>
                  )}
                </div>

                {item.id === "filetree" && item.tree && (
                  <div className="review-extra">
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => setTreeExpanded((v) => !v)}
                    >
                      {treeExpanded
                        ? getUiText("review.filetreeCollapse", lang)
                        : getUiText("review.filetreeExpand", lang)}
                    </button>
                    {treeExpanded && (
                      <div className="filetree-box">
                        <FileTree node={item.tree} />
                      </div>
                    )}
                  </div>
                )}

                {(item.id === "packages" || item.id === "frontend_packages") && (() => {
                  const hasDev = Boolean(item.dev && item.dev.length > 0);
                  return (
                  <div className="review-extra review-pkg-groups">
                    {item.runtime && item.runtime.length > 0 && (
                      <span className="review-pkg-inline">
                        {hasDev && (
                          <>
                            <span className="muted-tag">
                              {getUiText("review.runtime", lang)}:
                            </span>{" "}
                          </>
                        )}
                        <span className="mono-inline">
                          {item.runtime.map((id) => resolveCatalogPackageName(id, [])).join(", ")}
                        </span>
                      </span>
                    )}
                    {hasDev && item.dev && (
                      <span className="review-pkg-inline">
                        <span className="muted-tag">
                          {getUiText("review.dev", lang)}:
                        </span>{" "}
                        <span className="mono-inline">
                          {item.dev.map((id) => resolveCatalogPackageName(id, [])).join(", ")}
                        </span>
                      </span>
                    )}
                    {item.extra && item.extra.length > 0 && (
                      <span className="review-pkg-inline">
                        <span className="warning-tag">
                          {getUiText("review.extra", lang)}:
                        </span>{" "}
                        <span className="mono-inline">
                          {item.extra.join(", ")}
                        </span>
                      </span>
                    )}
                    {item.inactive_suggestions &&
                      item.inactive_suggestions.length > 0 && (
                        <span className="review-pkg-inline">
                          <span className="muted-tag">
                            {getUiText("review.inactiveSuggestions", lang)}:
                          </span>{" "}
                          <span className="mono-inline muted-text">
                            {item.inactive_suggestions.join(", ")}
                          </span>
                        </span>
                      )}
                  </div>
                  );
                })()}

                {renderDidYouMeanChips(item)}

                <ToolInstallCommand item={item} lang={lang} />

                {item.id === "folders" &&
                  item.folders &&
                  item.folders.length > 0 && (
                    <div className="review-extra folder-chip-row">
                      {item.folders.map((folder) => (
                        <span key={folder} className="review-folder-chip">
                          <span className="mono-inline">{folder}/</span>
                          {!isLocked && (
                            <button
                              type="button"
                              className="chip-remove"
                              title={getUiText("review.removeFolder", lang)}
                              onClick={() => onRemoveFolder(folder)}
                            >
                              ×
                            </button>
                          )}
                        </span>
                      ))}
                    </div>
                  )}
              </div>
            );
          })}
          </div>
        )}
      </div>

      <div className="review-footer">
        {review && !review.can_generate && blockingText && (
          <div className="blocking-banner" role="alert">
            <strong>{getUiText("review.blockedPrefix", lang)}</strong>{" "}
            {blockingText}
            {renderDidYouMeanChips(blockingItemObj)}
            {reopenedAfterFolderCreated &&
              blockingItemObj?.id === "target" &&
              blockingItemObj?.key === "target.exists" && (
                <div className="blocking-banner-hint">
                  {getUiText("review.reopenedFolderExistsHint", lang)}
                </div>
              )}
          </div>
        )}
        {isLocked ? (
          isCompleted && onNewProject ? (
            <div className="review-footer-actions review-done-actions">
              {onViewProject && (
                <button
                  type="button"
                  className="btn-primary generate-btn"
                  onClick={onViewProject}
                >
                  {getUiText("run.viewProjectBtn", lang)}
                </button>
              )}
              {onOpenSaveRecipe && (
                <div className="review-done-setup">
                  <button
                    type="button"
                    className={
                      savedPresetName
                        ? "btn-saved-muted generate-btn"
                        : "btn-secondary generate-btn"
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
                  <span
                    className="review-done-info"
                    tabIndex={0}
                    role="note"
                    aria-label={getUiText("run.saveRecipeHint", lang)}
                  >
                    i
                    <span className="review-done-info-text" role="tooltip">
                      {getUiText("run.saveRecipeHint", lang)}
                    </span>
                  </span>
                </div>
              )}
              <div className="review-done-more">
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={onNewProject}
                >
                  {getUiText("run.newProjectBtn", lang)}
                </button>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={onBackToReview}
                >
                  {getUiText("run.editAsNewProject", lang)}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="btn-secondary generate-btn"
              onClick={onBackToReview}
            >
              {getUiText(
                isCompleted ? "run.editAsNewProject" : "run.backToReview",
                lang
              )}
            </button>
          )
        ) : (
          <button
            type="button"
            className="btn-primary generate-btn"
            disabled={!review || !review.can_generate || forceBlocked}
            onClick={onGenerate}
          >
            <span>{getUiText("review.generateBtn", lang)}</span>
            <span className="btn-shortcut-hint" aria-hidden="true">
              {shortcutLabel}
            </span>
          </button>
        )}
      </div>
    </aside>
  );
}
