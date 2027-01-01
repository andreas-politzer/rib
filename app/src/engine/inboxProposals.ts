import type {
  InboxProposal,
  Language,
  ProposalKind,
} from "../types/contract";

// Wording copied from src/rib/card/card.html (object T) so chat cards and the
// app inbox always use the exact same DE and EN phrasing.
export const CARD_TEXT = {
  de: {
    retrofit: "Nachrüsten",
    commit: "Committen",
    push: "Pushen",
    merge: "Mergen",
    pull_request: "Pull Request",
    project: "Neues Projekt",
    github: "Auf GitHub veröffentlichen",
    docker: "Auf Docker Hub hochladen",
    check: "Projekt prüfen",
    message: "Nachricht",
    heldBack: "bleibt draußen (sieht nach Schlüssel aus)",
    leftOut: "bleibt draußen",
    to: "Ziel",
    commitLine: "Commit",
    firstBranch: "zuerst wird auch gesendet",
    removes: "wird auf dem Server gelöscht (schon enthalten)",
    states: {
      new: "neu",
      modified: "geändert",
      deleted: "gelöscht",
      renamed: "umbenannt",
    } as Record<string, string>,
    commitNote: "Committet nur diese Dateien. Gepusht wird nichts.", commitNoteOne: "Committet nur diese Datei. Gepusht wird nichts.",
    pushNote: "Kein Force-Push.",
    mainWarn: "Das ist der Hauptzweig.",
    dirtyNote: "Nicht Committetes bleibt hier.",
    committed: "Committet",
    pushed: "Gepusht",
    files: "Dateien",
    commits: "Commits",
    go: "Bestätigen",
    no: "Verwerfen",
    add: "neu",
    replace: "ersetzt",
    merged: "ergänzt",
    title: "Titel",
    text: "Text",
    draft: "Entwurf",
    deletes: "lokaler Zweig wird gelöscht",
    mergeNote: "Nur Fast-Forward auf diesem Rechner. Nichts wird gepusht.",
    prNote: "Legt den Pull Request auf GitHub an. Gemergt wird dabei nichts.",
    mergedDone: "Gemergt",
    removed: "Gelöscht",
    notPushedYet: "Noch nicht gepusht.",
    prDone: "Pull Request angelegt",
    repo: "Repository",
    visibility: "Sichtbarkeit",
    priv: "privat",
    pub: "ÖFFENTLICH",
    description: "Beschreibung",
    image: "Image",
    pubTick: "Ja, alle dürfen dieses Repository sehen.",
    noCommits: "Noch kein Commit vorhanden.",
    noLicense: "Ohne Lizenz darf niemand den Code verwenden.",
    githubNote: "Legt das Repository an. Gepusht wird nichts.",
    repoDone: "Repository angelegt",
    dockerNote:
      "Baut die Images und lädt sie hoch. Neue Repositorys sind auf Docker Hub meist öffentlich.",
    dirtyBuild: "Auch nicht Committetes kommt ins Image.",
    uploaded: "Hochgeladen",
    unchanged: "Lag schon genau so auf Docker Hub",
    installs: "wird installiert",
    scripts: "Skripte, die dabei laufen",
    branch: "Auf einem eigenen Zweig. Nichts wird committet oder gepusht.",
    open: "Läuft erst nach deinem Klick.",
    running: "Wird ausgeführt …",
    done: "Erledigt",
    failed: "Nicht ausgeführt",
    discarded: "Verworfen",
    replaced: "Durch einen neueren Vorschlag ersetzt",
    gone: "Dieser Vorschlag gilt nicht mehr. Ob etwas ausgeführt wurde, zeigt Rib.",
    onBranch: "auf Zweig",
    byHand: "Von Hand zu erledigen (in Rib ansehen)",
    checks: "Prüfungen",
    passed: "bestanden",
    notPassed: "fehlgeschlagen",
    skipped: "übersprungen",
    errors: {
      project_changed:
        "Das Projekt hat sich seit der Vorschau geändert. Nichts wurde ausgeführt. Lass es im Chat neu vorschlagen.",
      interrupted:
        "Der Lauf wurde abgebrochen. Bitte das Projekt in Rib prüfen.",
      not_started: "Der Lauf ließ sich nicht starten.",
      proposal_used: "Dieser Vorschlag wurde schon benutzt.",
      proposal_gone:
        "Dieser Vorschlag gilt nicht mehr. Ob etwas ausgeführt wurde, zeigt Rib.",
      confirm_public_needed:
        "Bitte zuerst bestätigen, dass alle dieses Repository sehen dürfen.",
      project_reading_disabled: "Der Chat-Zugriff ist in Rib ausgeschaltet.",
      commit_failed:
        "Der Commit ist gescheitert, zum Beispiel an einem Git-Hook. Nichts wurde committet.",
      push_rejected:
        "Der Server hat den Push abgelehnt. Er hat vermutlich neuere Commits.",
      push_auth: "Die Anmeldung am Server ist gescheitert.",
      push_hook_failed: "Der pre-push-Hook hat den Push verhindert.",
      push_failed: "Der Push ist gescheitert.",
      repo_name_taken: "Ein Repository mit diesem Namen gibt es schon.",
      docker_push_denied:
        "Docker Hub hat den Upload abgelehnt. Bitte die Docker-Anmeldung prüfen.",
      docker_not_running: "Docker läuft nicht.",
      pr_exists: "Für diesen Zweig gibt es schon einen Pull Request.",
      step_failed:
        "Ein Schritt ist gescheitert. Bitte das Projekt in Rib prüfen.",
      other: "Fehler",
    } as Record<string, string>,
    rolledBack: "Alles wurde zurückgenommen.",
    notRolledBack: "Bitte das Projekt in Rib prüfen.",
  },
  en: {
    retrofit: "Add to",
    commit: "Commit",
    push: "Push",
    merge: "Merge",
    pull_request: "Pull request",
    project: "New project",
    github: "Publish to GitHub",
    docker: "Upload to Docker Hub",
    check: "Check project",
    message: "Message",
    heldBack: "stays out (looks like a key)",
    leftOut: "stays out",
    to: "Target",
    commitLine: "Commit",
    firstBranch: "also sent first",
    removes: "gets deleted on the server (already included)",
    states: {
      new: "new",
      modified: "modified",
      deleted: "deleted",
      renamed: "renamed",
    } as Record<string, string>,
    commitNote: "Commits only these files. Nothing is pushed.", commitNoteOne: "Commits only this file. Nothing is pushed.",
    pushNote: "No force push.",
    mainWarn: "This is the default branch.",
    dirtyNote: "What is not committed stays here.",
    committed: "Committed",
    pushed: "Pushed",
    files: "files",
    commits: "commits",
    go: "Confirm",
    no: "Discard",
    add: "new",
    replace: "replaced",
    merged: "merged",
    title: "Title",
    text: "Text",
    draft: "draft",
    deletes: "local branch gets deleted",
    mergeNote: "Fast-forward only, on this computer. Nothing is pushed.",
    prNote: "Opens the pull request on GitHub. Nothing is merged.",
    mergedDone: "Merged",
    removed: "Removed",
    notPushedYet: "Not pushed yet.",
    prDone: "Pull request opened",
    repo: "Repository",
    visibility: "Visibility",
    priv: "private",
    pub: "PUBLIC",
    description: "Description",
    image: "Image",
    pubTick: "Yes, everyone may see this repository.",
    noCommits: "There is no commit yet.",
    noLicense: "Without a license nobody may use the code.",
    githubNote: "Creates the repository. Nothing is pushed.",
    repoDone: "Repository created",
    dockerNote:
      "Builds the images and uploads them. New repositories on Docker Hub are usually public.",
    dirtyBuild: "What is not committed goes into the image too.",
    uploaded: "Uploaded",
    unchanged: "Docker Hub already had exactly this",
    installs: "gets installed",
    scripts: "Scripts that run",
    branch: "On a branch of its own. Nothing is committed or pushed.",
    open: "Runs only after your click.",
    running: "Running …",
    done: "Done",
    failed: "Not carried out",
    discarded: "Discarded",
    replaced: "Replaced by a newer proposal",
    gone: "This proposal is no longer valid. Rib shows whether anything ran.",
    onBranch: "on branch",
    byHand: "To do by hand (see Rib)",
    checks: "Checks",
    passed: "passed",
    notPassed: "failed",
    skipped: "skipped",
    errors: {
      project_changed:
        "The project changed since the preview. Nothing was run. Have the chat propose it again.",
      interrupted: "The run was interrupted. Please check the project in Rib.",
      not_started: "The run could not be started.",
      proposal_used: "This proposal has already been used.",
      proposal_gone:
        "This proposal is no longer valid. Rib shows whether anything ran.",
      confirm_public_needed:
        "Please confirm first that everyone may see this repository.",
      project_reading_disabled: "Chat access is switched off in Rib.",
      commit_failed:
        "The commit failed, for example on a Git hook. Nothing was committed.",
      push_rejected:
        "The server rejected the push. It probably has newer commits.",
      push_auth: "Signing in to the server failed.",
      push_hook_failed: "The pre-push hook stopped the push.",
      push_failed: "The push failed.",
      repo_name_taken: "A repository with this name already exists.",
      docker_push_denied:
        "Docker Hub refused the upload. Please check the Docker login.",
      docker_not_running: "Docker is not running.",
      pr_exists: "There is already a pull request for this branch.",
      step_failed: "A step failed. Please check the project in Rib.",
      other: "Error",
    } as Record<string, string>,
    rolledBack: "Everything was taken back.",
    notRolledBack: "Please check the project in Rib.",
  },
} as const;

function many(n: number, word: string): string {
  return `${n} ${n === 1 ? word.replace(/(Datei)en$|s$/, "$1") : word}`;
}

export function getProposalKindLabel(
  kind: ProposalKind,
  lang: Language
): string {
  const t = CARD_TEXT[lang];
  return t[kind] ?? kind;
}

export function formatProposalTime(
  createdAtUtc: string | null | undefined,
  lang: Language,
  now: Date = new Date()
): string {
  if (!createdAtUtc) return "";
  const dt = new Date(createdAtUtc);
  if (Number.isNaN(dt.getTime())) return "";
  const locale = lang === "de" ? "de-DE" : "en-GB";
  const sameDay =
    dt.getFullYear() === now.getFullYear() &&
    dt.getMonth() === now.getMonth() &&
    dt.getDate() === now.getDate();
  if (sameDay) {
    return dt.toLocaleTimeString(locale, {
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  return dt.toLocaleString(locale, {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export interface ProposalPreviewLine {
  label: string;
  value: string;
}

export interface ProposalPreviewView {
  subtitle: string;
  lines: ProposalPreviewLine[];
  note: string;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function formatRetrofitPreviewItems(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  return items.map((item) => {
    if (typeof item === "string") return item;
    if (item && typeof item === "object") {
      const rec = item as Record<string, unknown>;
      if (typeof rec.path === "string") return rec.path;
      if (typeof rec.name === "string") return rec.name;
      if (typeof rec.tool === "string") {
        const pkgs = asStringArray(rec.packages);
        return pkgs.length > 0 ? `${rec.tool}: ${pkgs.join(", ")}` : rec.tool;
      }
    }
    return JSON.stringify(item);
  });
}

export function buildProposalPreview(
  proposal: InboxProposal,
  lang: Language
): ProposalPreviewView {
  const t = CARD_TEXT[lang];
  const kind = proposal.kind;
  const changes = proposal.changes ?? {};
  const preview = proposal.preview ?? {};
  const lines: ProposalPreviewLine[] = [];
  let subtitle = "";
  let note = "";

  if (kind === "commit") {
    subtitle = typeof preview.branch === "string" ? preview.branch : "";
    if (typeof changes.message === "string" && changes.message) {
      lines.push({ label: `${t.message}:`, value: changes.message });
    }
    if (Array.isArray(preview.files)) {
      for (const entry of preview.files) {
        if (!entry || typeof entry !== "object") continue;
        const rec = entry as Record<string, unknown>;
        const state = typeof rec.state === "string" ? rec.state : "";
        const path = typeof rec.path === "string" ? rec.path : "";
        if (path) {
          lines.push({ label: t.states[state] ?? state, value: path });
        }
      }
    }
    for (const path of asStringArray(preview.held_back)) {
      lines.push({ label: `${t.heldBack}:`, value: path });
    }
    for (const path of asStringArray(preview.left_out)) {
      lines.push({ label: `${t.leftOut}:`, value: path });
    }
    const single = Array.isArray(preview.files) && preview.files.length === 1;
    note = single ? t.commitNoteOne : t.commitNote;
  } else if (kind === "push") {
    const branch = typeof preview.branch === "string" ? preview.branch : "";
    const ahead = typeof preview.ahead === "number" ? preview.ahead : 0;
    subtitle = `${branch} · ${many(ahead, t.commits)}`;
    lines.push({
      label: `${t.to}:`,
      value:
        typeof preview.target === "string" && preview.target
          ? preview.target
          : "origin",
    });
    if (typeof preview.first === "string" && preview.first) {
      lines.push({ label: `${t.firstBranch}:`, value: preview.first });
    }
    for (const subject of asStringArray(preview.commits)) {
      lines.push({ label: t.commitLine, value: subject });
    }
    for (const name of asStringArray(preview.removes_remote_branches)) {
      lines.push({ label: `${t.removes}:`, value: name });
    }
    note = [
      t.pushNote,
      preview.is_default_branch ? t.mainWarn : "",
      preview.dirty ? t.dirtyNote : "",
    ]
      .filter(Boolean)
      .join(" ");
  } else if (kind === "merge") {
    const branch = typeof preview.branch === "string" ? preview.branch : "";
    const target = typeof preview.target === "string" ? preview.target : "";
    const count = typeof preview.count === "number" ? preview.count : 0;
    subtitle = `${branch} → ${target} · ${many(count, t.commits)}`;
    for (const subject of asStringArray(preview.commits)) {
      lines.push({ label: t.commitLine, value: subject });
    }
    for (const name of asStringArray(preview.removes_branches)) {
      lines.push({ label: `${t.deletes}:`, value: name });
    }
    note = t.mergeNote;
  } else if (kind === "pull_request") {
    const branch = typeof preview.branch === "string" ? preview.branch : "";
    const base = typeof preview.base === "string" ? preview.base : "";
    subtitle = `${branch} → ${base}${changes.draft ? ` · ${t.draft}` : ""}`;
    lines.push({
      label: `${t.to}:`,
      value:
        typeof preview.target === "string" && preview.target
          ? preview.target
          : "GitHub",
    });
    if (typeof changes.title === "string" && changes.title) {
      lines.push({ label: `${t.title}:`, value: changes.title });
    }
    if (typeof changes.body === "string" && changes.body) {
      lines.push({ label: `${t.text}:`, value: changes.body });
    }
    for (const subject of asStringArray(preview.commits)) {
      lines.push({ label: t.commitLine, value: subject });
    }
    note = t.prNote;
  } else if (kind === "github") {
    const isPublic = changes.visibility === "public";
    subtitle = isPublic ? t.pub : t.priv;
    if (typeof changes.repo_name === "string" && changes.repo_name) {
      lines.push({ label: `${t.repo}:`, value: changes.repo_name });
    }
    lines.push({
      label: `${t.visibility}:`,
      value: isPublic ? t.pub : t.priv,
    });
    if (typeof changes.description === "string" && changes.description) {
      lines.push({ label: `${t.description}:`, value: changes.description });
    }
    note = [
      t.githubNote,
      preview.has_commits ? "" : t.noCommits,
      preview.has_license ? "" : t.noLicense,
    ]
      .filter(Boolean)
      .join(" ");
  } else if (kind === "docker") {
    subtitle = "Docker Hub";
    for (const img of asStringArray(preview.images)) {
      lines.push({ label: `${t.image}:`, value: img });
    }
    note = [t.dockerNote, preview.dirty ? t.dirtyBuild : ""]
      .filter(Boolean)
      .join(" ");
  } else {
    // retrofit
    const flatChanges = Object.values(changes)
      .flatMap((v) => (Array.isArray(v) ? v : v ? [v] : []))
      .filter((v): v is string => typeof v === "string");
    subtitle = flatChanges.join(", ");
    const pairs: Array<[string, string]> = [
      ["would_add", t.add],
      ["would_replace", t.replace],
      ["would_merge", t.merged],
      ["installs", t.installs],
      ["scripts", t.scripts],
    ];
    for (const [key, label] of pairs) {
      for (const name of formatRetrofitPreviewItems(preview[key])) {
        lines.push({ label, value: name });
      }
    }
    note = t.branch;
  }

  return { subtitle, lines, note };
}

export function formatProposalSuccess(
  proposal: InboxProposal,
  lang: Language
): { text: string; tone: "ok" | "warn" } {
  const t = CARD_TEXT[lang];
  const outcome = proposal.result ?? {};
  const kind = proposal.kind;

  if (kind === "commit") {
    const branch = typeof outcome.branch === "string" ? outcome.branch : "";
    const commit = typeof outcome.commit === "string" ? outcome.commit : "";
    const files = typeof outcome.files === "number" ? outcome.files : 0;
    return {
      text: `${t.committed} ${t.onBranch} ${branch}: ${commit}, ${many(files, t.files)}.`,
      tone: "ok",
    };
  }
  if (kind === "push") {
    const pushed = typeof outcome.pushed === "number" ? outcome.pushed : 0;
    const branch = typeof outcome.branch === "string" ? outcome.branch : "";
    return {
      text: `${t.pushed}: ${many(pushed, t.commits)} (${branch}).`,
      tone: "ok",
    };
  }
  if (kind === "merge") {
    const merged = typeof outcome.merged === "number" ? outcome.merged : 0;
    const branch = typeof outcome.branch === "string" ? outcome.branch : "";
    const target = typeof outcome.target === "string" ? outcome.target : "";
    const parts = [
      `${t.mergedDone}: ${many(merged, t.commits)} (${branch} → ${target}).`,
    ];
    const removed = asStringArray(outcome.removed_branches);
    if (removed.length > 0) {
      parts.push(`${t.removed}: ${removed.join(", ")}.`);
    }
    if (outcome.has_remote) {
      parts.push(t.notPushedYet);
    }
    return { text: parts.join(" "), tone: "ok" };
  }
  if (kind === "pull_request") {
    const url = typeof outcome.url === "string" ? outcome.url : "";
    return {
      text: `${t.prDone}${url ? `: ${url}` : "."}`,
      tone: "ok",
    };
  }
  if (kind === "github") {
    const repoUrl =
      typeof outcome.repo_url === "string" ? outcome.repo_url : "";
    return {
      text: `${t.repoDone}${repoUrl ? `: ${repoUrl}` : "."}`,
      tone: "ok",
    };
  }
  if (kind === "docker") {
    const images = asStringArray(outcome.images);
    return {
      text: `${outcome.unchanged ? t.unchanged : t.uploaded}: ${images.join(", ")}`,
      tone: "ok",
    };
  }

  // retrofit
  const branch = typeof outcome.branch === "string" ? outcome.branch : "";
  const parts = [`${t.done} ${t.onBranch} ${branch}.`];
  const checks = Array.isArray(outcome.checks)
    ? (outcome.checks as Array<Record<string, unknown>>)
    : [];
  const checkLabels = checks.map((c) => {
    const name = typeof c.name === "string" ? c.name : "";
    const status = c.skipped ? t.skipped : c.ok ? t.passed : t.notPassed;
    return `${name}: ${status}`;
  });
  if (checkLabels.length > 0) {
    parts.push(`${t.checks}: ${checkLabels.join(", ")}.`);
  }
  if (typeof outcome.by_hand === "number" && outcome.by_hand > 0) {
    parts.push(`${t.byHand}: ${outcome.by_hand}.`);
  }
  const hasFailedCheck = checks.some((c) => c.ok === false);
  return { text: parts.join(" "), tone: hasFailedCheck ? "warn" : "ok" };
}

export function formatProposalFailure(
  proposal: InboxProposal,
  lang: Language
): string {
  const t = CARD_TEXT[lang];
  const outcome = proposal.result ?? {};
  const code = typeof outcome.code === "string" ? outcome.code : "other";
  const step = typeof outcome.step === "string" ? outcome.step : "";
  const why =
    t.errors[code] ?? `${t.errors.other}: ${code}${step ? ` (${step})` : ""}`;
  const back =
    outcome.rolled_back === true
      ? ` ${t.rolledBack}`
      : outcome.rolled_back === false
        ? ` ${t.notRolledBack}`
        : "";
  return `${t.failed}. ${why}${back}`;
}

export function formatProposalActionError(
  code: string | undefined,
  lang: Language
): string {
  const t = CARD_TEXT[lang];
  if (code === "proposal_gone") return t.gone;
  if (code && t.errors[code]) return t.errors[code];
  return code ? `${t.errors.other}: ${code}` : t.errors.other;
}

export function proposalNeedsPublicConfirm(proposal: InboxProposal): boolean {
  return (
    proposal.status === "open" &&
    proposal.kind === "github" &&
    proposal.changes?.visibility === "public"
  );
}

export function mergeInboxProposals(
  liveProposals: readonly InboxProposal[],
  trackedProposals: readonly InboxProposal[]
): InboxProposal[] {
  const trackedById = new Map<string, InboxProposal>();
  for (const item of trackedProposals) {
    trackedById.set(item.proposal_id, item);
  }
  const out: InboxProposal[] = [];
  const seen = new Set<string>();
  for (const item of trackedProposals) {
    out.push(item);
    seen.add(item.proposal_id);
  }
  for (const item of liveProposals) {
    if (seen.has(item.proposal_id)) continue;
    out.push(item);
    seen.add(item.proposal_id);
  }
  return out;
}
