import { useState } from "react";
import {
  buildProposalPreview,
  CARD_TEXT,
  formatProposalFailure,
  formatProposalSuccess,
  formatProposalTime,
  getProposalKindLabel,
  proposalNeedsPublicConfirm,
} from "../engine/inboxProposals";
import { getUiText } from "../i18n/uiStrings";
import type {
  InboxDraftSummary,
  InboxProposal,
  Language,
} from "../types/contract";

export interface InboxPopoverProps {
  lang: Language;
  proposals: readonly InboxProposal[];
  drafts: readonly InboxDraftSummary[];
  activeDraftId: string | null;
  proposalErrors: Readonly<Record<string, string>>;
  confirmingIds: Readonly<Record<string, boolean>>;
  onConfirmProposal: (proposal: InboxProposal, confirmPublic: boolean) => void;
  onDiscardProposal: (proposal: InboxProposal) => void;
  onDismissProposalResult: (proposalId: string) => void;
  onLoadDraft: (draftId: string) => void;
  onDiscardDraft: (draftId: string) => void;
  onClose: () => void;
}

export function InboxPopover({
  lang,
  proposals,
  drafts,
  activeDraftId,
  proposalErrors,
  confirmingIds,
  onConfirmProposal,
  onDiscardProposal,
  onDismissProposalResult,
  onLoadDraft,
  onDiscardDraft,
  onClose,
}: InboxPopoverProps) {
  const [publicTicks, setPublicTicks] = useState<Record<string, boolean>>({});
  const t = CARD_TEXT[lang];

  return (
    <div className="inbox-popover" role="dialog">
      <div className="inbox-popover-head">
        <span className="inbox-popover-title">
          {getUiText("header.inbox", lang)}
        </span>
        <button
          type="button"
          className="btn-ghost btn-sm inbox-close-btn"
          aria-label={getUiText("modal.close", lang)}
          onClick={onClose}
        >
          ×
        </button>
      </div>

      {proposals.map((item) => {
        const previewView = buildProposalPreview(item, lang);
        const timeStr = formatProposalTime(item.created_at, lang);
        const needsPublicTick = proposalNeedsPublicConfirm(item);
        const publicChecked = Boolean(publicTicks[item.proposal_id]);
        const isBusy =
          item.status === "running" || Boolean(confirmingIds[item.proposal_id]);
        const actionError = proposalErrors[item.proposal_id] ?? null;
        const doneInfo =
          item.status === "done" ? formatProposalSuccess(item, lang) : null;
        const failedText =
          item.status === "failed" ? formatProposalFailure(item, lang) : null;

        return (
          <div
            key={item.proposal_id}
            className={`inbox-row inbox-proposal-card is-status-${item.status}`}
          >
            <div className="inbox-proposal-head">
              <div className="inbox-proposal-title">
                <strong>
                  {getProposalKindLabel(item.kind, lang)}: {item.project_name}
                </strong>
                {previewView.subtitle && (
                  <span className="inbox-proposal-sub">
                    {previewView.subtitle}
                  </span>
                )}
              </div>
              {timeStr && (
                <span className="inbox-proposal-time">{timeStr}</span>
              )}
            </div>

            {item.status === "open" && (
              <div className="inbox-proposal-badge is-open">
                {getUiText("header.inboxOpenFromChat", lang)}
              </div>
            )}
            {item.status === "failed" && (
              <div className="inbox-proposal-badge is-failed">
                {getUiText("header.inboxFailedBadge", lang)}
              </div>
            )}

            {previewView.lines.length > 0 && (
              <div className="inbox-proposal-box">
                {previewView.lines.map((line, idx) => (
                  <div
                    key={`${item.proposal_id}-line-${idx}`}
                    className="inbox-proposal-line"
                  >
                    <span className="inbox-proposal-label">{line.label}</span>{" "}
                    <code className="mono-inline">{line.value}</code>
                  </div>
                ))}
              </div>
            )}

            {item.status === "open" && previewView.note && (
              <div className="inbox-proposal-note">
                {t.open} {previewView.note}
              </div>
            )}

            {item.status === "running" && (
              <div className="inbox-proposal-status" role="status">
                {t.running}
              </div>
            )}

            {doneInfo && (
              <div
                className={`inbox-proposal-status is-${doneInfo.tone}`}
                role="status"
              >
                {doneInfo.text}
              </div>
            )}

            {failedText && (
              <div className="inbox-proposal-status is-err" role="alert">
                {failedText}
              </div>
            )}

            {actionError && (
              <div className="inbox-proposal-status is-err" role="alert">
                {actionError}
              </div>
            )}

            {needsPublicTick && (
              <label className="inbox-public-tick">
                <input
                  type="checkbox"
                  disabled={isBusy}
                  checked={publicChecked}
                  onChange={(e) =>
                    setPublicTicks((prev) => ({
                      ...prev,
                      [item.proposal_id]: e.target.checked,
                    }))
                  }
                />
                <span>{t.pubTick}</span>
              </label>
            )}

            <div className="inbox-proposal-actions">
              {item.status === "open" && (
                <>
                  <button
                    type="button"
                    className="btn-primary btn-sm"
                    disabled={isBusy || (needsPublicTick && !publicChecked)}
                    onClick={() => onConfirmProposal(item, publicChecked)}
                  >
                    {t.go}
                  </button>
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    disabled={isBusy}
                    onClick={() => onDiscardProposal(item)}
                  >
                    {t.no}
                  </button>
                </>
              )}

              {item.status === "failed" && (
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  disabled={isBusy}
                  onClick={() => onDiscardProposal(item)}
                >
                  {t.no}
                </button>
              )}

              {item.status === "done" && (
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => onDismissProposalResult(item.proposal_id)}
                >
                  {getUiText("modal.close", lang)}
                </button>
              )}
            </div>
          </div>
        );
      })}

      {drafts.length === 0 && proposals.length === 0 ? (
        <div className="inbox-empty">{getUiText("header.inboxEmpty", lang)}</div>
      ) : (
        drafts.map((item) => {
          const isLoaded = item.draft_id === activeDraftId;
          return (
            <div key={item.draft_id} className="inbox-row">
              <div className="inbox-info">
                <div className="inbox-name">
                  <strong>{item.project_name}</strong>{" "}
                  <span className="badge-subtle">
                    {getUiText("header.inboxRev", lang, {
                      rev: item.revision,
                    })}
                  </span>
                  {isLoaded && (
                    <span className="loaded-badge">
                      {getUiText("header.inboxLoadedBadge", lang)}
                    </span>
                  )}
                </div>
                {item.changed_fields.length > 0 && (
                  <div className="inbox-changed">
                    {getUiText("header.draftChanged", lang, {
                      fields: item.changed_fields.join(", "),
                    })}
                  </div>
                )}
              </div>
              <div className="inbox-actions">
                <button
                  type="button"
                  className="btn-primary btn-sm"
                  onClick={() => onLoadDraft(item.draft_id)}
                >
                  {getUiText("header.inboxLoad", lang)}
                </button>
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={() => onDiscardDraft(item.draft_id)}
                >
                  {getUiText("header.inboxDiscard", lang)}
                </button>
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
