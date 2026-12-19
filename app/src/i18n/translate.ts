import messagesData from "../data/messages.json";
import type { Language, LocalizedText } from "../types/contract";

const messages = messagesData as Record<Language, Record<string, string>>;

export interface LabeledItem {
  id: string;
  label: LocalizedText;
}

function formatParamValue(
  key: string,
  value: string | number | string[],
  lang: Language,
  availableAddons?: LabeledItem[]
): string {
  if (Array.isArray(value)) {
    if (key === "addons" && availableAddons && availableAddons.length > 0) {
      return value
        .map((id) => {
          const found = availableAddons.find((a) => a.id === id);
          return found ? resolveLocalized(found.label, lang) : id;
        })
        .join(", ");
    }
    return value.join(", ");
  }
  return String(value);
}

function interpolate(
  template: string,
  params: Record<string, string | number | string[]> | undefined,
  lang: Language,
  availableAddons?: LabeledItem[]
): string {
  if (!params) return template;
  let result = template;
  for (const [k, v] of Object.entries(params)) {
    result = result.replaceAll(
      `{${k}}`,
      formatParamValue(k, v, lang, availableAddons)
    );
  }
  return result;
}

export function resolveLocalized(value: LocalizedText, lang: Language): string {
  if (typeof value === "string") return value;
  return value[lang] || value.en || "";
}

export function tEngine(
  key: string,
  params: Record<string, string | number | string[]> | undefined,
  lang: Language,
  fallbackDetail?: string,
  availableAddons?: LabeledItem[]
): string {
  const dict = messages[lang] ?? messages.en;
  const template = dict[key] ?? messages.en[key];
  if (template) {
    return interpolate(template, params, lang, availableAddons);
  }
  if (fallbackDetail && fallbackDetail.trim().length > 0) {
    return fallbackDetail;
  }
  return key;
}

export function tLabel(
  itemId: string,
  lang: Language,
  fallbackLabel?: string
): string {
  const key = `label.${itemId}`;
  const dict = messages[lang] ?? messages.en;
  const template = dict[key] ?? messages.en[key];
  if (template) return template;
  if (fallbackLabel && fallbackLabel.trim().length > 0) return fallbackLabel;
  return itemId;
}

export function tError(
  code: string,
  lang: Language,
  fallbackMessage?: string
): string {
  const key = `error.${code}`;
  const dict = messages[lang] ?? messages.en;
  const template = dict[key] ?? messages.en[key];
  if (template) return template;
  if (fallbackMessage && fallbackMessage.trim().length > 0) {
    return fallbackMessage;
  }
  return code;
}

/**
 * Safely formats error.details regardless of whether it is:
 * - missing / null / primitive
 * - an object { field, reason } (contract v0.1 for invalid_draft / invalid_settings)
 * - an object { step, exit_code, output } (contract v0.1 for step_failed)
 * - a list of { field, reason } objects (legacy fallback)
 */
export function formatErrorDetails(details: unknown): string | null {
  if (details === null || details === undefined) return null;

  if (Array.isArray(details)) {
    const parts = details
      .map((entry) => formatSingleDetailObject(entry))
      .filter((s): s is string => Boolean(s));
    return parts.length > 0 ? parts.join(" · ") : null;
  }

  if (typeof details === "object") {
    return formatSingleDetailObject(details);
  }

  return null;
}

function formatSingleDetailObject(obj: unknown): string | null {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const rec = obj as Record<string, unknown>;

  if (typeof rec.field === "string" && typeof rec.reason === "string") {
    return `${rec.field}: ${rec.reason}`;
  }
  if (typeof rec.reason === "string") {
    return rec.reason;
  }
  if (typeof rec.step === "string") {
    const headerBits: string[] = [`step=${rec.step}`];
    if (typeof rec.exit_code === "number") {
      headerBits.push(`exit=${rec.exit_code}`);
    }
    const header = headerBits.join(" · ");

    if (Array.isArray(rec.output)) {
      const lines = rec.output
        .filter((line): line is string => typeof line === "string")
        .map((line) => line.trimEnd())
        .filter((line) => line.length > 0)
        .slice(-10);
      return lines.length > 0 ? `${header}\n${lines.join("\n")}` : header;
    }

    if (typeof rec.output === "string" && rec.output.trim().length > 0) {
      const lines = rec.output
        .trim()
        .split(/\r?\n/)
        .slice(-10);
      return `${header}\n${lines.join("\n")}`;
    }

    return header;
  }
  return null;
}
