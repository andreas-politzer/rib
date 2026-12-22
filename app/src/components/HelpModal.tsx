import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import pkg from "../../package.json";
import rawHelpContent from "../data/help_content.json";
import {
  createInitialOpenHelpBlocks,
  openHelpBlock,
  resolveRelatedHelpBlocks,
  selectHelpLanguage,
  toggleHelpBlock,
  type HelpContentFile,
} from "../engine/helpLogic";
import { getUiText } from "../i18n/uiStrings";
import type { Language } from "../types/contract";

interface HelpModalProps {
  lang: Language;
  onLanguageChange: (next: Language) => void;
  onClose: () => void;
}

const HELP_CONTENT = rawHelpContent as HelpContentFile;
const APP_VERSION = typeof pkg.version === "string" ? pkg.version : "";

export function HelpModal({ lang, onLanguageChange, onClose }: HelpModalProps) {
  const langContent = useMemo(
    () => selectHelpLanguage(HELP_CONTENT, lang),
    [lang]
  );

  const [openIds, setOpenIds] = useState<Set<string>>(() =>
    createInitialOpenHelpBlocks(selectHelpLanguage(HELP_CONTENT, lang).blocks)
  );

  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const blockRefs = useRef<Record<string, HTMLElement | null>>({});
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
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

  function handleOpenRelated(targetId: string) {
    setOpenIds((prev) => openHelpBlock(prev, targetId));
    requestAnimationFrame(() => {
      const el = blockRefs.current[targetId];
      el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }

  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card help-modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="help-modal-title" className="help-modal-heading">
            {getUiText("help.title", lang)}
          </h2>
          <div className="lang-switch" role="group" aria-label="Language">
            <button
              type="button"
              className={lang === "en" ? "is-active" : ""}
              onClick={() => onLanguageChange("en")}
            >
              EN
            </button>
            <button
              type="button"
              className={lang === "de" ? "is-active" : ""}
              onClick={() => onLanguageChange("de")}
            >
              DE
            </button>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="btn-ghost btn-sm"
            aria-label={getUiText("help.close", lang)}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="modal-body help-modal-body">
          <p className="help-intro">{langContent.intro}</p>

          <div className="help-accordion">
            {langContent.blocks.map((block) => {
              const isOpen = openIds.has(block.id);
              const panelId = `help-panel-${block.id}`;
              const relatedBlocks = resolveRelatedHelpBlocks(
                block,
                langContent.blocks
              );

              return (
                <section
                  key={block.id}
                  ref={(el) => {
                    blockRefs.current[block.id] = el;
                  }}
                  className={`help-block ${isOpen ? "is-open" : ""}`}
                >
                  <button
                    type="button"
                    className="help-block-trigger"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() =>
                      setOpenIds((prev) => toggleHelpBlock(prev, block.id))
                    }
                  >
                    <span className="help-block-trigger-text">
                      <span className="help-block-title">{block.title}</span>
                      <span className="help-block-summary">{block.summary}</span>
                    </span>
                    <span className="help-block-chevron" aria-hidden="true">
                      {isOpen ? "▾" : "▸"}
                    </span>
                  </button>

                  {isOpen && (
                    <div id={panelId} className="help-block-body">
                      {block.sections.map((section, idx) => (
                        <div key={`${block.id}-sec-${idx}`} className="help-section">
                          <h3 className="help-section-heading">
                            {section.heading}
                          </h3>
                          {section.paragraphs.map((para, pIdx) => (
                            <p
                              key={`${block.id}-sec-${idx}-p-${pIdx}`}
                              className="help-paragraph"
                            >
                              {para}
                            </p>
                          ))}
                          {Array.isArray(section.steps) &&
                            section.steps.length > 0 && (
                              <ol className="help-steps">
                                {section.steps.map((step, sIdx) => (
                                  <li key={`${block.id}-sec-${idx}-s-${sIdx}`}>
                                    {step}
                                  </li>
                                ))}
                              </ol>
                            )}
                        </div>
                      ))}

                      {relatedBlocks.length > 0 && (
                        <div className="help-related-row">
                          <span className="help-related-label">
                            {getUiText("help.relatedLabel", lang)}:
                          </span>
                          <div className="help-related-links">
                            {relatedBlocks.map((rel) => (
                              <button
                                key={rel.id}
                                type="button"
                                className="help-related-link"
                                onClick={() => handleOpenRelated(rel.id)}
                              >
                                {rel.title}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </div>

        <div className="modal-footer help-modal-footer">
          <span className="help-version-label">
            {getUiText("help.versionLabel", lang, { version: APP_VERSION })}
          </span>
          <button type="button" className="btn-secondary btn-sm" onClick={onClose}>
            {getUiText("help.close", lang)}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
