export interface HelpSection {
  heading: string;
  paragraphs: string[];
  steps?: string[];
}

export interface HelpBlock {
  id: string;
  title: string;
  summary: string;
  sections: HelpSection[];
  related: string[];
}

export interface HelpLanguageContent {
  intro: string;
  blocks: HelpBlock[];
}

export interface HelpContentFile {
  schema_version: number;
  de: HelpLanguageContent;
  en: HelpLanguageContent;
}

export function selectHelpLanguage(
  content: HelpContentFile,
  lang: string
): HelpLanguageContent {
  if (lang === "de") return content.de;
  return content.en;
}

export function createInitialOpenHelpBlocks(
  blocks: readonly HelpBlock[]
): Set<string> {
  if (blocks.length === 0) return new Set<string>();
  return new Set<string>([blocks[0].id]);
}

export function toggleHelpBlock(
  openIds: ReadonlySet<string>,
  blockId: string
): Set<string> {
  const next = new Set<string>(openIds);
  if (next.has(blockId)) {
    next.delete(blockId);
  } else {
    next.add(blockId);
  }
  return next;
}

export function openHelpBlock(
  openIds: ReadonlySet<string>,
  blockId: string
): Set<string> {
  if (openIds.has(blockId)) return new Set<string>(openIds);
  const next = new Set<string>(openIds);
  next.add(blockId);
  return next;
}

export function resolveRelatedHelpBlocks(
  block: HelpBlock,
  allBlocks: readonly HelpBlock[]
): HelpBlock[] {
  const byId = new Map<string, HelpBlock>();
  for (const item of allBlocks) {
    byId.set(item.id, item);
  }
  const result: HelpBlock[] = [];
  for (const relId of block.related) {
    const target = byId.get(relId);
    if (target) {
      result.push(target);
    }
  }
  return result;
}

const FORBIDDEN_HELP_WORDS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: "Update", pattern: /\bupdate\b/i },
  { label: "aktualisieren", pattern: /aktualisieren/i },
  { label: "Prüfseite", pattern: /prüfseite/i },
];

function checkForbiddenWords(
  text: string,
  location: string,
  errors: string[]
): void {
  for (const rule of FORBIDDEN_HELP_WORDS) {
    if (rule.pattern.test(text)) {
      errors.push(`${location} contains forbidden word "${rule.label}"`);
    }
  }
}

export function validateHelpContent(raw: unknown): string[] {
  const errors: string[] = [];
  if (!raw || typeof raw !== "object") {
    return ["help_content must be an object"];
  }
  const data = raw as Record<string, unknown>;
  if (data.schema_version !== 1) {
    errors.push(`schema_version must be 1, got ${String(data.schema_version)}`);
  }

  const langs = ["de", "en"] as const;
  const parsedLangs: Partial<Record<(typeof langs)[number], HelpLanguageContent>> = {};

  for (const lang of langs) {
    const entry = data[lang];
    if (!entry || typeof entry !== "object") {
      errors.push(`Missing language object "${lang}"`);
      continue;
    }
    const langObj = entry as Record<string, unknown>;
    if (typeof langObj.intro !== "string" || langObj.intro.trim().length === 0) {
      errors.push(`${lang}.intro must be a non-empty string`);
    } else {
      checkForbiddenWords(langObj.intro, `${lang}.intro`, errors);
    }
    if (!Array.isArray(langObj.blocks) || langObj.blocks.length === 0) {
      errors.push(`${lang}.blocks must be a non-empty array`);
      continue;
    }
    parsedLangs[lang] = langObj as unknown as HelpLanguageContent;

    const seenIds = new Set<string>();
    const allIds = new Set<string>();
    for (const b of langObj.blocks) {
      if (b && typeof b === "object" && typeof (b as HelpBlock).id === "string") {
        allIds.add((b as HelpBlock).id);
      }
    }

    for (let bi = 0; bi < langObj.blocks.length; bi += 1) {
      const b = langObj.blocks[bi] as Record<string, unknown>;
      const loc = `${lang}.blocks[${bi}]`;
      if (!b || typeof b !== "object") {
        errors.push(`${loc} must be an object`);
        continue;
      }
      const id = typeof b.id === "string" ? b.id.trim() : "";
      if (!id) {
        errors.push(`${loc}.id must be a non-empty string`);
      } else if (seenIds.has(id)) {
        errors.push(`${loc}.id "${id}" is duplicated`);
      } else {
        seenIds.add(id);
      }
      const blockLoc = id ? `${lang}.${id}` : loc;

      if (typeof b.title !== "string" || b.title.trim().length === 0) {
        errors.push(`${blockLoc}.title must be non-empty`);
      } else {
        checkForbiddenWords(b.title, `${blockLoc}.title`, errors);
      }

      if (typeof b.summary !== "string" || b.summary.trim().length === 0) {
        errors.push(`${blockLoc}.summary must be non-empty`);
      } else {
        checkForbiddenWords(b.summary, `${blockLoc}.summary`, errors);
      }

      if (!Array.isArray(b.sections) || b.sections.length === 0) {
        errors.push(`${blockLoc}.sections must be a non-empty array`);
      } else {
        for (let si = 0; si < b.sections.length; si += 1) {
          const sec = b.sections[si] as Record<string, unknown>;
          const secLoc = `${blockLoc}.sections[${si}]`;
          if (!sec || typeof sec !== "object") {
            errors.push(`${secLoc} must be an object`);
            continue;
          }
          if (typeof sec.heading !== "string" || sec.heading.trim().length === 0) {
            errors.push(`${secLoc}.heading must be non-empty`);
          } else {
            checkForbiddenWords(sec.heading, `${secLoc}.heading`, errors);
          }
          if (!Array.isArray(sec.paragraphs) || sec.paragraphs.length === 0) {
            errors.push(`${secLoc}.paragraphs must be a non-empty array`);
          } else {
            for (let pi = 0; pi < sec.paragraphs.length; pi += 1) {
              const p = sec.paragraphs[pi];
              if (typeof p !== "string" || p.trim().length === 0) {
                errors.push(`${secLoc}.paragraphs[${pi}] must be non-empty`);
              } else {
                checkForbiddenWords(p, `${secLoc}.paragraphs[${pi}]`, errors);
              }
            }
          }
          if (sec.steps !== undefined) {
            if (!Array.isArray(sec.steps)) {
              errors.push(`${secLoc}.steps must be an array when present`);
            } else {
              for (let sti = 0; sti < sec.steps.length; sti += 1) {
                const st = sec.steps[sti];
                if (typeof st !== "string" || st.trim().length === 0) {
                  errors.push(`${secLoc}.steps[${sti}] must be non-empty`);
                } else {
                  checkForbiddenWords(st, `${secLoc}.steps[${sti}]`, errors);
                }
              }
            }
          }
        }
      }

      if (!Array.isArray(b.related)) {
        errors.push(`${blockLoc}.related must be an array`);
      } else {
        for (const rel of b.related) {
          if (typeof rel !== "string" || !allIds.has(rel)) {
            errors.push(`${blockLoc}.related references unknown id "${String(rel)}"`);
          }
        }
      }
    }
  }

  if (parsedLangs.de && parsedLangs.en) {
    const deIds = parsedLangs.de.blocks.map((b) => b.id);
    const enIds = parsedLangs.en.blocks.map((b) => b.id);
    if (
      deIds.length !== enIds.length ||
      deIds.some((id, idx) => id !== enIds[idx])
    ) {
      errors.push(
        `de and en block ids/order differ: de=[${deIds.join(",")}] vs en=[${enIds.join(",")}]`
      );
    } else {
      for (let i = 0; i < parsedLangs.de.blocks.length; i += 1) {
        const deCount = Array.isArray(parsedLangs.de.blocks[i].sections)
          ? parsedLangs.de.blocks[i].sections.length
          : -1;
        const enCount = Array.isArray(parsedLangs.en.blocks[i].sections)
          ? parsedLangs.en.blocks[i].sections.length
          : -1;
        if (deCount !== enCount) {
          errors.push(
            `Block "${deIds[i]}" section count differs: de=${deCount}, en=${enCount}`
          );
        }
      }
    }
  }

  return errors;
}
