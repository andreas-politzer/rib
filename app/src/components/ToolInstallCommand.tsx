import { useEffect, useRef, useState } from "react";
import { copyTextToClipboard } from "../engine/projectsLogic";
import { getToolInstallCommand } from "../engine/refitLogic";
import { getUiText } from "../i18n/uiStrings";
import type { Language, ReviewItem } from "../types/contract";

interface ToolInstallCommandProps {
  item: Pick<ReviewItem, "status" | "install_command">;
  lang: Language;
}

export function ToolInstallCommand({ item, lang }: ToolInstallCommandProps) {
  const cmd = getToolInstallCommand(item);
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  if (!cmd) return null;

  function handleCopy() {
    if (!cmd) return;
    void copyTextToClipboard(cmd).then((ok) => {
      if (!ok) return;
      setCopied(true);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setCopied(false);
        timerRef.current = null;
      }, 2000);
    });
  }

  return (
    <div className="tool-install-cmd-row">
      <code className="tool-install-cmd-code mono-inline">{cmd}</code>
      <button
        type="button"
        className="btn-secondary btn-sm"
        onClick={handleCopy}
      >
        {getUiText(
          copied ? "tool.copiedInstallCmd" : "tool.copyInstallCmd",
          lang
        )}
      </button>
    </div>
  );
}
