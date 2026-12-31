import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { registerDialogEscape } from "../engine/dialogEscape";
import { isChatReadsProjectsSwitchDisabled } from "../engine/updateLogic";
import { getUiText } from "../i18n/uiStrings";
import type {
  ChatClientInfo,
  ClientActionResponse,
  Language,
  ListClientsResponse,
} from "../types/contract";

export interface ClientErrorInfo {
  code: string;
  message: string;
}

export type ClientActionOutcome =
  | { ok: true; data: ClientActionResponse }
  | { ok: false; error: ClientErrorInfo };

interface RowFeedback {
  kind: "success" | "info" | "error";
  text: string;
  extraNote?: string;
}

interface ConnectChatModalProps {
  lang: Language;
  chatReadsProjects: boolean;
  chatReadsProjectsReady: boolean;
  onToggleChatReadsProjects: (
    enabled: boolean
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onListClients: () => Promise<
    | { ok: true; data: ListClientsResponse }
    | { ok: false; error: ClientErrorInfo }
  >;
  onConnectClient: (clientId: string) => Promise<ClientActionOutcome>;
  onDisconnectClient: (clientId: string) => Promise<ClientActionOutcome>;
  onClose: () => void;
}

export function ConnectChatModal({
  lang,
  chatReadsProjects,
  chatReadsProjectsReady,
  onToggleChatReadsProjects,
  onListClients,
  onConnectClient,
  onDisconnectClient,
  onClose,
}: ConnectChatModalProps) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<ClientErrorInfo | null>(null);
  const [clients, setClients] = useState<ChatClientInfo[]>([]);
  const [manualConfig, setManualConfig] = useState("");

  const [confirmClientId, setConfirmClientId] = useState<string | null>(null);
  const [busyClientId, setBusyClientId] = useState<string | null>(null);
  const [rowFeedback, setRowFeedback] = useState<Record<string, RowFeedback>>(
    {}
  );

  const [otherOpen, setOtherOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [chatReadsSaving, setChatReadsSaving] = useState(false);
  const [chatReadsError, setChatReadsError] = useState<string | null>(null);

  const connectBusy = busyClientId !== null || chatReadsSaving;
  useEffect(
    () =>
      registerDialogEscape(
        () => !connectBusy,
        () => {
          if (confirmClientId !== null) {
            setConfirmClientId(null);
            return;
          }
          onClose();
        }
      ),
    [connectBusy, confirmClientId, onClose]
  );

  async function handleToggleChatReads(nextValue: boolean) {
    if (isChatReadsProjectsSwitchDisabled(chatReadsProjectsReady, chatReadsSaving)) {
      return;
    }
    setChatReadsSaving(true);
    setChatReadsError(null);
    try {
      const outcome = await onToggleChatReadsProjects(nextValue);
      if (!outcome.ok) {
        setChatReadsError(outcome.error);
      }
    } finally {
      setChatReadsSaving(false);
    }
  }

  const fetchClients = useCallback(async () => {
    const res = await onListClients();
    if (res.ok) {
      setClients(res.data.clients);
      setManualConfig(res.data.manual_config);
      setLoadError(null);
    } else {
      setLoadError(res.error);
    }
    setLoading(false);
  }, [onListClients]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    void onListClients().then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setClients(res.data.clients);
        setManualConfig(res.data.manual_config);
        setLoadError(null);
      } else {
        setLoadError(res.error);
      }
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [onListClients]);

  async function handleConfirmConnect(client: ChatClientInfo) {
    setBusyClientId(client.id);
    setConfirmClientId(null);

    const outcome = await onConnectClient(client.id);
    if (outcome.ok) {
      const { changed, needs_restart } = outcome.data;
      if (changed) {
        const hint = needs_restart
          ? getUiText("connect.restartHint", lang, { name: client.name })
          : client.kind === "cli"
            ? getUiText("connect.newSessionHint", lang)
            : getUiText("connect.status.connected", lang);
        setRowFeedback((prev) => ({
          ...prev,
          [client.id]: { kind: "success", text: hint },
        }));
      } else {
        setRowFeedback((prev) => ({
          ...prev,
          [client.id]: {
            kind: "info",
            text: getUiText("connect.alreadyConnected", lang),
          },
        }));
      }
      await fetchClients();
    } else {
      const extraNote =
        outcome.error.code === "client_config_invalid"
          ? getUiText("connect.didNotTouch", lang)
          : undefined;
      setRowFeedback((prev) => ({
        ...prev,
        [client.id]: {
          kind: "error",
          text: outcome.error.message,
          extraNote,
        },
      }));
    }

    setBusyClientId(null);
  }

  async function handleDisconnect(client: ChatClientInfo) {
    setBusyClientId(client.id);
    if (confirmClientId === client.id) {
      setConfirmClientId(null);
    }

    const outcome = await onDisconnectClient(client.id);
    if (outcome.ok) {
      const { changed, needs_restart } = outcome.data;
      if (changed) {
        const hint = needs_restart
          ? getUiText("connect.restartHint", lang, { name: client.name })
          : client.kind === "cli"
            ? getUiText("connect.newSessionHint", lang)
            : getUiText("connect.status.notConnected", lang);
        setRowFeedback((prev) => ({
          ...prev,
          [client.id]: { kind: "success", text: hint },
        }));
      } else {
        setRowFeedback((prev) => ({
          ...prev,
          [client.id]: {
            kind: "info",
            text: getUiText("connect.alreadyDisconnected", lang),
          },
        }));
      }
      await fetchClients();
    } else {
      const extraNote =
        outcome.error.code === "client_config_invalid"
          ? getUiText("connect.didNotTouch", lang)
          : undefined;
      setRowFeedback((prev) => ({
        ...prev,
        [client.id]: {
          kind: "error",
          text: outcome.error.message,
          extraNote,
        },
      }));
    }

    setBusyClientId(null);
  }

  async function handleCopyManualConfig() {
    if (!manualConfig) return;
    try {
      await navigator.clipboard.writeText(manualConfig);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // Clipboard API unavailable in restricted contexts; ignore quietly
    }
  }

  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card modal-wide"
        role="dialog"
        aria-modal="true"
        aria-label={getUiText("connect.title", lang)}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3>{getUiText("connect.title", lang)}</h3>
          <button type="button" className="btn-ghost btn-sm" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="modal-body">
          <div className="field settings-update-field">
            <div className="settings-update-row">
              <label className="settings-checkbox-label">
                <input
                  type="checkbox"
                  checked={chatReadsProjects}
                  disabled={isChatReadsProjectsSwitchDisabled(
                    chatReadsProjectsReady,
                    chatReadsSaving
                  )}
                  onChange={(e) => void handleToggleChatReads(e.target.checked)}
                />
                <span>
                  {getUiText("settings.chatReadsProjectsLabel", lang)}
                </span>
              </label>
            </div>
            <span className="field-hint">
              {getUiText("settings.chatReadsProjectsHint", lang)}
            </span>
            {chatReadsError && (
              <div className="blocking-banner" role="alert">
                {chatReadsError}
              </div>
            )}
          </div>

          {loading && (
            <div className="connect-loading">
              {getUiText("connect.loading", lang)}
            </div>
          )}

          {!loading && loadError && (
            <div className="blocking-banner" role="alert">
              <div>{loadError.message}</div>
              {loadError.code === "client_config_invalid" && (
                <strong>{getUiText("connect.didNotTouch", lang)}</strong>
              )}
            </div>
          )}

          {!loading && !loadError && (
            <div className="connect-client-list">
              {clients.map((client) => {
                const feedback = rowFeedback[client.id];
                const isBusy = busyClientId === client.id;
                const isConfirming = confirmClientId === client.id;

                const statusLabel = !client.detected
                  ? getUiText("connect.status.notInstalled", lang)
                  : client.connected
                    ? getUiText("connect.status.connected", lang)
                    : getUiText("connect.status.notConnected", lang);

                const statusChipClass = !client.detected
                  ? "client-chip-muted"
                  : client.connected
                    ? "client-chip-ok"
                    : "client-chip-neutral";

                const rowClass =
                  feedback?.kind === "success"
                    ? "connect-client-row is-row-success"
                    : feedback?.kind === "error"
                      ? "connect-client-row is-row-error"
                      : "connect-client-row";

                return (
                  <div key={client.id} className={rowClass}>
                    <div className="connect-row-main">
                      <div className="connect-row-info">
                        <div className="connect-row-title">
                          <strong>{client.name}</strong>
                          <span className={`client-chip ${statusChipClass}`}>
                            {statusLabel}
                          </span>
                        </div>
                        {!client.detected ? (
                          <div className="connect-row-sub">
                            {getUiText("connect.notFoundHint", lang)}
                          </div>
                        ) : client.config_path ? (
                          <div className="connect-row-sub mono-inline">
                            {client.config_path}
                          </div>
                        ) : (
                          <div className="connect-row-sub">
                            {getUiText("connect.confirmCli", lang)}
                          </div>
                        )}
                      </div>

                      <div className="connect-row-actions">
                        {!client.detected ? (
                          <button
                            type="button"
                            className="btn-secondary btn-sm"
                            disabled
                          >
                            {getUiText("connect.btnConnect", lang)}
                          </button>
                        ) : client.connected ? (
                          <button
                            type="button"
                            className="btn-secondary btn-sm"
                            disabled={isBusy}
                            onClick={() => void handleDisconnect(client)}
                          >
                            {getUiText("connect.btnDisconnect", lang)}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn-primary btn-sm"
                            disabled={isBusy || isConfirming}
                            onClick={() => setConfirmClientId(client.id)}
                          >
                            {getUiText("connect.btnConnect", lang)}
                          </button>
                        )}
                      </div>
                    </div>

                    {isConfirming && (
                      <div className="connect-confirm-box">
                        <p className="connect-confirm-text">
                          {getUiText("connect.confirmText", lang, {
                            name: client.name,
                          })}
                        </p>
                        <div className="connect-confirm-target">
                          {client.kind === "cli" || !client.config_path ? (
                            <span>{getUiText("connect.confirmCli", lang)}</span>
                          ) : (
                            <span className="mono-inline">
                              {getUiText("connect.confirmFile", lang, {
                                path: client.config_path,
                              })}
                            </span>
                          )}
                        </div>
                        <div className="connect-confirm-actions">
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            onClick={() => setConfirmClientId(null)}
                          >
                            {getUiText("modal.cancel", lang)}
                          </button>
                          <button
                            type="button"
                            className="btn-primary btn-sm"
                            onClick={() => void handleConfirmConnect(client)}
                          >
                            {getUiText("connect.btnConfirm", lang)}
                          </button>
                        </div>
                      </div>
                    )}

                    {feedback && (
                      <div
                        className={`connect-feedback connect-feedback-${feedback.kind}`}
                        role={feedback.kind === "error" ? "alert" : "status"}
                      >
                        <span>{feedback.text}</span>
                        {feedback.extraNote && (
                          <strong className="connect-feedback-note">
                            {" "}
                            {feedback.extraNote}
                          </strong>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="connect-other-section">
            <button
              type="button"
              className="always-toggle"
              onClick={() => setOtherOpen((v) => !v)}
            >
              {otherOpen ? "▾" : "▸"}{" "}
              {getUiText("connect.otherPrograms", lang)}
            </button>

            {otherOpen && (
              <div className="connect-other-body">
                <p className="connect-browser-hint">
                  {getUiText("connect.browserHint", lang)}
                </p>
                <div className="manual-config-wrap">
                  <pre className="manual-config-code">
                    <code>{manualConfig}</code>
                  </pre>
                  <button
                    type="button"
                    className="btn-secondary btn-sm manual-copy-btn"
                    onClick={() => void handleCopyManualConfig()}
                    disabled={!manualConfig}
                  >
                    {copied
                      ? getUiText("connect.copiedBtn", lang)
                      : getUiText("connect.copyBtn", lang)}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {getUiText("modal.close", lang)}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
