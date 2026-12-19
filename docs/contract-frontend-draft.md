# Vertragsentwurf: Teil `frontend` (React + TypeScript)

Status: **Entwurf zur Abstimmung**, noch nicht Teil von `docs/contract.md`. Nach Freigabe wandern die Abschnitte in den Vertrag (Abschnitte 1, 2.3, 5.3, 6, 7) und dieser Entwurf wird gelöscht. Benennung: der Teil heißt `frontend`, auf dem Bildschirm stehen "Python" und "Frontend" (mit dem Rahmenwerk, heute "React + TypeScript"). Das Wort "Web" kommt nur im Baustein "Web-API" vor.

## 1. Entwurf: `ecosystem` wird `ecosystems`

| Feld | Typ | Pflicht | Standard | Regeln |
|---|---|---|---|---|
| `ecosystems` | Liste von Texten | ja | `["python"]` | Werte `python` und `frontend`, mindestens einer, keine Doppelten. Die Engine liefert sie in der Reihenfolge `python`, `frontend`. |

- Das alte Feld `ecosystem: "python"` wird weiter angenommen und als `["python"]` gelesen (wie das alte `kind`). Antworten enthalten nie mehr `ecosystem`.
- Die Bausteine tragen schon ein Feld `ecosystem` (heute immer `python`). Regel: ein Baustein ist nur wählbar, wenn sein Ökosystem in `ecosystems` steht.
- **Ordnerbild (`frontend_dir`, abgeleitet, nicht Teil des Entwurfs):** nur `python`: Hauptordner. Nur `frontend`: Hauptordner. Beide: Python im Hauptordner (`src/`, `tests/`), das Frontend in `frontend/`. Die Engine nennt `frontend_dir` (`""` oder `"frontend"`) in `check_draft` und im Ergebnis. Es gibt genau eine Frontend-Vorlage, nur dieses Zielverzeichnis ändert sich.
- Bei beiden Teilen ist `frontend` ein verbotener Name in `folders` (wie `src` und `tests`).

- **Rahmenwerk:** `template_options.frontend_framework`, Text, nur mit `frontend`, Standard `"react"`. Heute ist nur `react` zulässig, alles andere ergibt `invalid_draft` (`details.field = "template_options.frontend_framework"`). Vue und Svelte kommen später als weitere Werte, erst wenn die React-Strecke steht. Die Liste der zulässigen Werte liefert `get_options` (`frontend_frameworks`: `{ id, label, node_min }`), die App fest verdrahtet nichts. Jedes Rahmenwerk bringt sein eigenes Prüfwerkzeug und seine eigene Mindestversion von Node mit. Es darf also nirgends angenommen werden, dass alle Rahmenwerke dasselbe Werkzeug nutzen.

## 2. Welche Optionen zu welchem Teil gehören

| Feld | gilt für |
|---|---|
| `template_options.python_version`, `addons`, `precommit`, `dockerfile` | nur mit `python` |
| `template_options.frontend_framework` | nur mit `frontend` |
| `catalog_packages`, `extra_packages`, `suggested_extra_packages` | nur mit `python` |
| `docker_build`, `docker_push`, `docker_hub_user` | nur mit `python` (sie hängen am Dockerfile) |
| `template_options.ci`, `agents_md` | beide Teile, Inhalt je Teil (siehe unten) |
| `github`, `folders`, `apps_to_open` | immer |

Verstoß: `invalid_draft`, `details.field` nennt das Feld, `details.reason_key` ist `draft.option_needs_python`. Ohne `python` müssen die Python-Felder leer oder `false` sein. Die App blendet sie dann aus und setzt sie zurück. Es entsteht nie eine Python-Datei in einem reinen Frontend-Projekt.

- **CI:** nur Python: wie heute. Nur Frontend: ein Workflow mit `npm ci`, Prüfen, Test, Build. Beide: ein Workflow mit zwei Aufträgen.
- **AGENTS.md und README:** je Teil ein Abschnitt, mit den Befehlen `npm run lint`, `npm run format`, `npm test`, `npm run build`. Der Text schreibt das Prüfwerkzeug (Biome) ausdrücklich vor.
- **Dockerfile bei beiden Teilen:** es deckt nur Python ab, die README des Projekts sagt das. Ein Dockerfile für das Frontend ist ein späteres Kapitel.
- **Pakete im Frontend:** Stufe 1 hat feste Pakete aus der Vorlage und keine Auswahl. Eine Paketauswahl für npm (mit Prüfung und Vorschlägen) kommt in einer späteren Stufe.
- **Verbindung bei `api` plus `frontend`:** die Vorlage trägt in `frontend/vite.config.ts` einen Entwicklungs-Proxy auf den Port der API ein.

## 3. Rezepte

Ein Rezept bekommt das Feld `ecosystems` (Liste, wie im Entwurf). Alte Rezepte ohne Feld gelten als `["python"]`. Die App bietet nur Rezepte an, deren `ecosystems` alle im Entwurf stehen. `data-analysis` ist `["python"]`. `apply` eines nicht passenden Rezepts: `unknown_preset`.

## 4. Schritte (Abschnitt 2.3) und Zustände

Neue Schritte, optional, nur mit `frontend`:

| `step` | Aktion | optional |
|---|---|---|
| `install_frontend` | `npm install` im Frontend-Ordner (erzeugt `package-lock.json`, wird eingecheckt) | ja (`frontend`) |
| `verify_frontend` | `npm run lint`, `npm test`, `npm run build` | ja (`frontend`) |

Reihenfolge: `validate`, `create_project`, `install_packages`, `install_frontend`, `verify_project`, `verify_frontend`, `init_git`, dann wie bisher. Ohne `python` sind `install_packages` und `verify_project` `skipped`.

- Neue Zustände gibt es nicht. `PACKAGES_INSTALLED` gilt, sobald alle zutreffenden Installationsschritte fertig sind, `VERIFIED` nach allen zutreffenden Prüfschritten. Die Liste `steps` zeigt je Schritt `done`, `pending` oder `skipped`, `resume` macht dort weiter.
- `reopen_draft` ist auch nach einem Fehler in `install_frontend` und `verify_frontend` erlaubt (alles lokal).
- Die Liste `steps` hat dann elf Einträge statt neun. Die Oberfläche baut sie aus der Liste, nicht aus festen Nummern, wie schon heute.

## 5. Bestätigungsseite (Abschnitt 5.3)

Neuer fester Eintrag `frontend` (nur mit `frontend`): Werkzeugprüfung.

| Schlüssel | Status | Parameter |
|---|---|---|
| `frontend.ok` | ok | `node`, `npm` (gefundene Versionen) |
| `frontend.node_missing` | error | `required` |
| `frontend.node_too_old` | error | `found`, `required` |
| `frontend.npm_missing` | error | |

- Die Mindestversion kommt nicht von Hand, sondern aus den festgelegten Versionen der Vorlage (Feld `engines`). Stand 19.12.2026 gilt wegen Vitest Node 22.12 oder höher (Vite allein: 20.19 oder 22.12).
- `get_options` liefert die Mindestversion je Rahmenwerk (`frontend_frameworks[].node_min`), damit die App sie vor der Prüfseite nennen kann.
- Der Eintrag `filetree` zeigt beide Bäume, `packages` bekommt `frontend_runtime` und `frontend_dev` (feste Listen). Der Eintrag `docker_image` und `addons` bleiben wie heute und erscheinen nur mit `python`.
- Fehlerfall bei `generate`: Node fehlt oder zu alt gibt den Code `node_unavailable` (`details.found`, `details.required`), bevor etwas angelegt wird.

## 6. Namen und Mock

- npm-Paketname des Frontends ist der `slug` (Abschnitt 4 gilt unverändert).
- `docs/mock_responses.json` bekommt: nur Frontend, beide Teile, `frontend.node_too_old`. Ich pflege die Datei und synchronisiere die Kopie in `app/src/data/`.

## 7. Was die Oberfläche (Gemini) daraus macht

- Tab 1: zwei Schalter "Python" und "Frontend", mindestens einer an. Beim Frontend steht das Rahmenwerk (heute fest "React + TypeScript"; eine Auswahl erscheint erst, wenn `get_options` mehr als ein Rahmenwerk liefert). Python-Felder (Version, Paketkatalog, PyPI-Pakete, Bausteine) und die Karten Pre-commit und Docker erscheinen nur bei "Python". Das Abschalten des Teils setzt seine Felder zurück, mit Rückfrage, wenn sie belegt sind.
- Rezepte filtern nach `ecosystems`. Die Pille "Basis: ..." und "Optionen zurücksetzen" bleiben.
- Prüfseite: neuer Eintrag `frontend` wird wie die anderen Engine-Texte allgemein angezeigt. Auto-Neuprüfung bei `frontend.node_missing` und `frontend.node_too_old` (der Nutzer behebt es im Terminal).
- Texte: "Oberfläche" und "Frontend", nie "Web".

## 8. Bewusst offen

- Vue und Svelte: erst nach der React-Strecke. Vorbehalt: ob Biome `.vue`- und `.svelte`-Dateien vollständig prüft, ist offen und wird bei dem jeweiligen Rahmenwerk geprüft. Sonst nutzt dieses Rahmenwerk ESLint und Prettier.
- Biome wird an einem Probeprojekt geprüft, bevor die Vorlage darauf aufbaut. Fällt es durch, wechselt die Vorlage auf ESLint und Prettier, der Vertrag ändert sich dadurch nicht.
- Paketauswahl für npm, Docker und Next.js, Tauri: spätere Kapitel.
