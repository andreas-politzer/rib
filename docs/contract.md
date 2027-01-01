# Rib: Vertrag (Contract)

Version 0.1, Stand 17.12.2026. Einzige Wahrheit für die Schnittstelle zwischen Frontend (`app/`), Engine (`src/rib/`) und MCP. Maßgeblich für Werte und Regeln bleibt `Projects/Project Generator/Architekturplan.md` im Vault. Änderungen am Vertrag nur ergänzend. Wünsche des Frontends stehen unter "Offene Wünsche" ganz unten.

Beispielantworten zu jeder Nachricht: `docs/mock_responses.json`.

## 0. Grundregeln

- Zwei getrennte Teile: **Teil A** (MCP, Chat zur Engine) hat genau vier Werkzeuge (seit 0.22.0; vorher zwei). **Teil B** (App zur Engine) hat mehr Nachrichten, die das MCP nie aufrufen kann.
- Ein Feld, das hier nicht steht, gibt es nicht. Unbekannte Felder werden abgelehnt (`invalid_draft`).
- Alle Texte sind reiner Text. Das Frontend zeigt sie nie als HTML an.
- Keine Zugangsdaten in Textfeldern. Muster wie `ghp_`, `github_pat_`, `sk-` werden abgelehnt (`invalid_text`).
- Das Frontend pflegt keine eigene Optionsliste. Alles kommt aus `get_options` (Teil B) beziehungsweise `get_template_options` (Teil A).
- `ecosystems` ist eine Liste aus `python` und `frontend` (mindestens ein Eintrag). Das alte Feld `ecosystem: "python"` wird weiter gelesen und als `["python"]` behandelt, Antworten enthalten es nie.
- Der Zielpfad (`target_dir`) kommt nie aus einem Chat-Entwurf, nur aus der App (Teil B).
- Die App ist zweisprachig (Englisch und Deutsch), Standard ist Englisch. Die Engine liefert Schlüssel, die App übersetzt (Abschnitt 10).

## 1. Der Entwurf (Draft)

| Feld | Typ | Pflicht | Standard | Regeln |
|---|---|---|---|---|
| `ecosystems` | Liste von Texten | ja | `["python"]` | Werte `python`, `node`, `rust` (beide seit 0.18.0, Abschnitt 1.9), `frontend` und `desktop`, mindestens einer, keine Doppelten, höchstens eine Backend-Sprache. Die Engine liefert sie in der Reihenfolge `python`, `node`, `frontend`, `desktop`. `frontend` ist die Oberfläche (React, Vue oder Svelte mit TypeScript); bei Python und Frontend liegt Python im Hauptordner und das Frontend in `frontend/`, sonst liegt der jeweils einzige Teil im Hauptordner (`frontend_dir`, abgeleitet). `desktop` (seit 0.14.0, Abschnitt 1.8) ist die Desktop-Hülle (Tauri) um das Frontend und verlangt `frontend` |
| `based_on_preset` | Text oder null | nein | null | ID eines Rezepts; Felder im Entwurf überschreiben das Rezept |
| `project_name` | Text | ja | | 2 bis 50 Zeichen, eine Zeile (sonst `invalid_text`), Ableitung der Namen siehe Abschnitt 4 |
| `readme_intro` | Text | nein | `""` | bis 2000 Zeichen, reiner Text |
| `template_options` | Objekt | ja | siehe unten | |
| `catalog_packages` | Liste von IDs | nein | `[]` | nur IDs aus dem Katalog, bis 50 |
| `suggested_extra_packages` | Liste von Texten | nein | `[]` | bis 10, immer inaktiv, keine URLs, kein `git+`, kein `--` |
| `extra_packages` | Liste von Texten | nein | `[]` | **nur aus der App**, bis 20, aktiv: wird als Laufzeitpaket installiert. Jeder Name von PyPI, auch mit Version oder Extras (`rich>=13`, `uvicorn[standard]`). Keine URLs, kein `git+`, kein `--`, keine Leerzeichen, keine Doppelten (Groß-/Kleinschreibung und `_` gegen `-` zählen als gleich) |
| `folders` | Liste von Pfaden | nein | `[]` | **vorläufig**, siehe Abschnitt 1.2 |
| `github` | Objekt | ja | siehe unten | |
| `docker_build` | Wahrheitswert | nein | `false` | baut das Image auf diesem Computer, nichts wird hochgeladen. Nur mit `template_options.dockerfile`. Wird von einem Push immer miterzwungen (die Engine liefert dann `true`) |
| `docker_push` | Liste von Texten | nein | `[]` | Ziele fürs Hochladen: `ghcr` (GitHub-Registry, braucht `github.create`) und/oder `dockerhub`. Jedes höchstens einmal, die Engine liefert sie in der festen Reihenfolge `ghcr`, `dockerhub`. Braucht `template_options.dockerfile`. Der alte Wert `true` wird weiter angenommen und bedeutet `["ghcr"]`, `false` bedeutet `[]` |
| `docker_hub_user` | Text | nein | `""` | Docker-Hub-Benutzername (der Anmeldename, nicht der Image-Name), 4 bis 30 Kleinbuchstaben und Ziffern (Großbuchstaben macht die Engine klein). Pflicht, sobald `docker_push` `dockerhub` enthält. Der Hub braucht kein GitHub-Repository |
| `apps_to_open` | Liste | nein | aus `local.yaml` | aus `warp`, `editor`, `finder`, `docker`. Die Engine öffnet sie immer in fester Reihenfolge (Docker, Finder, Editor, Warp), unabhängig von der Reihenfolge im Entwurf, damit das Terminal zuletzt kommt und vorn liegt |

### 1.1 Unterobjekte

`template_options`:

| Feld | Typ | Standard |
|---|---|---|
| `python_version` | Text, aus der Liste der Engine | Standard der Vorlage |
| `addons` | Liste von Texten, IDs aus `addons` (Abschnitt 1.4) | `[]` |
| `ci` | Wahrheitswert | `false` |
| `dockerfile` | Wahrheitswert | `false` |
| `agents_md` | Wahrheitswert | `false` |
| `precommit` | Wahrheitswert | `false` |
| `dependabot` | Wahrheitswert | `false` (legt `.github/dependabot.yml` an: wöchentliche Pull Requests für neue Versionen; je ein Eintrag für `github-actions` (mit `ci`), `uv` (Python), `npm` (Frontend), `cargo` (Desktop) und `docker` (mit `dockerfile`); gilt für alle Teile) |
| `postgres` | Wahrheitswert | `false` (seit 0.19.0; eine Postgres-Datenbank, für jede Backend-Sprache, Abschnitt 1.10. Ohne Backend: `invalid_draft`, `reason_key` `draft.option_needs_backend`) |
| `sqlite` | Wahrheitswert | `false` (seit 0.23.0; eine SQLite-Datenbank in einer Datei, für jede Backend-Sprache, Abschnitt 1.10.1. Ohne Backend: `invalid_draft`, `reason_key` `draft.option_needs_backend`) |
| `frontend_framework` | Text oder null | `null` (mit `frontend`: `"react"`) |
| `frontend_addons` | Liste von Texten, IDs aus `frontend_addons` (Abschnitt 1.5) | `[]` |
| `desktop_identifier` | Text oder null | `null` (mit `desktop`: aus dem Namen abgeleitet, Abschnitt 1.8) |

`github`:

| Feld | Typ | Standard | Regeln |
|---|---|---|---|
| `create` | Wahrheitswert | `false` | bei `false` entfallen alle folgenden Felder |
| `repo_name` | Text | abgeleitet (Abschnitt 4) | |
| `visibility` | `"private"` oder `"public"` | `"private"` | |
| `license` | `"MIT"`, `"Apache-2.0"`, `"GPL-3.0"`, `"none"` | null | Lizenzdatei des Projekts, seit 0.23.0 auch mit `create: false`; Pflicht, wenn `visibility = public`. MIT kommt aus der Vorlage (Inhaber: Git-Benutzername, fehlt er, gibt es eine Warnung), Apache-2.0 und GPL-3.0 liefert Rib selbst mit, ohne `gh`. Setups (Rezepte) speichern die Lizenz nicht |
| `description` | Text | `""` | bis 200 Zeichen, eine Zeile, ein Satz, geht an GitHub und als Vorgabe in den README-Einschub |
| `push` | Wahrheitswert | `true` bei private, `false` bei public | |

### 1.2 `folders` (vorläufig)

Liste zusätzlicher leerer Ordner, die mit `.gitkeep` angelegt werden. Regeln: relativer Pfad, nur `a-z`, `0-9`, `_`, `-` und `/`, höchstens 3 Ebenen, höchstens 20 Einträge, keine Dopplungen, kein `..`, kein führender `/`. Verboten sind die Namen `.git`, `.github`, `.venv`, `src`, `tests`, und bei beiden Teilen auch `frontend`. Auf der Bestätigungsseite ist jeder Ordner einzeln abwählbar. Das Feld ist noch nicht im Architekturplan eingetragen.

### 1.3 Semantische Regeln

- Jedes Docker-Ziel (`docker_build = true` oder nicht leeres `docker_push`) verlangt `template_options.dockerfile = true`, sonst `invalid_draft` (`details.field` ist `docker_push` bzw. `docker_build`).
- `docker_push` mit `ghcr` verlangt `github.create = true`, mit `dockerhub` ein gültiges `docker_hub_user` (`details.field = "docker_hub_user"`), sonst `invalid_draft`.
- Bei `invalid_draft` zu den Docker-Feldern trägt `details` zusätzlich `reason_key`, einen Nachrichtenschlüssel aus `messages.json` (`draft.docker_needs_dockerfile`, `draft.docker_ghcr_needs_github`, `draft.docker_hub_user_required`, `draft.docker_hub_user_invalid`, `draft.docker_targets_invalid`, `draft.option_needs_python`, `draft.option_needs_backend`, `draft.option_needs_frontend`). Die App zeigt den übersetzten Text und fällt ohne Schlüssel auf `details.reason` (Englisch) zurück.
- Ein Image-Name im Hub ist `<docker_hub_user>/<slug>:latest`, bei ghcr.io `ghcr.io/<konto>/<repo>:latest` (wie bisher). Die lokale Marke ist `<slug>:latest`. Nie Passwörter oder Token: die Engine nutzt nur die vorhandene Anmeldung von Docker.
- Seit 0.18.0 gehört jeder Baustein zu seiner Sprache (Abschnitt 1.9). Ohne `python` müssen die Python-Optionen leer oder `false` sein: `template_options.python_version`, `addons`, `precommit`, dazu (bis 0.19.0) `catalog_packages`, `suggested_extra_packages`, `extra_packages`; die Pakete gelten seit 0.20.0 für jedes Backend (Abschnitt 1.11). Verstoß: `invalid_draft`, `details.field` nennt das Feld, `details.reason_key` ist `draft.option_needs_python`. `ci` und `agents_md` gelten für beide Teile (CI mit einem Auftrag je Teil, AGENTS.md und README mit einem Abschnitt je Teil). Pre-commit deckt nur Python ab. Das Dockerfile und alle Docker-Felder (`dockerfile`, `docker_build`, `docker_push`, `docker_hub_user`) gelten seit 0.8.0 für beide Teile (Abschnitt 1.6).

- **Keine Vorauswahl in der App:** `get_options.defaults.ecosystems` ist `[]`. Ein frisches Formular hat keinen Teil angehakt; die App zeigt dann "Wähle mindestens einen Teil", sperrt „Weiter zur Prüfung“ und ruft `check_draft` und `update_draft` erst auf, wenn mindestens ein Teil gewählt ist. Die Engine verlangt weiterhin mindestens einen Eintrag in `ecosystems` (leer ist `invalid_draft`); die leere Liste ist nur ein Zustand im Formular und wird nie gesendet. Entwürfe aus dem Chat haben immer mindestens einen Teil (Schema-Standard `["python"]`).
- Was die App bei `ecosystems: ["frontend"]` sendet (ausgeblendete Python-Felder, damit beim Umschalten kein Fehler entsteht):

  | Feld | Wert |
  |---|---|
  | `template_options.python_version` | `null` (oder weglassen). Nie `""`: ein leerer Text ist ungültig (`must look like 3.12`), jeder gesetzte Wert wird abgelehnt. |
  | `template_options.addons` | `[]` |
  | `template_options.frontend_addons` | die gewählten IDs aus `get_options.frontend_addons`, ohne `frontend` immer `[]` |
  | `template_options.precommit`, `template_options.dockerfile` | `false` |
  | `catalog_packages`, `suggested_extra_packages`, `extra_packages` | `[]` |
  | `docker_build` | `false` |
  | `docker_push` | `[]` |
  | `docker_hub_user` | `""` (leer; das Feld ist ein Text, kein `null`) |
  | `template_options.frontend_framework` | `"react"` (weggelassen oder `null` setzt die Engine selbst auf `"react"`) |
  | `template_options.desktop_identifier` | `null` (ohne `desktop` ist jeder andere Wert ungültig, `draft.option_needs_desktop`) |

  Beim Zurückschalten auf `python` setzt die App `python_version` wieder auf `defaults.python_version`. `null` bedeutet bei vorhandenem `python`: Standard der Vorlage.
- `template_options.frontend_framework` gibt es nur mit `frontend` (sonst `invalid_draft`, `details.reason_key` ist `draft.option_needs_frontend`). Zulässig sind `react`, `vue` und `svelte` (seit 0.8.0), die Liste kommt aus `get_options.frontend_frameworks` (`{ id, label, node_min }`). Jedes Rahmenwerk bringt sein eigenes Prüfwerkzeug und seine Mindestversion von Node mit.
- `github.visibility = "public"` verlangt `github.license`.
- Steht ein Name aus `suggested_extra_packages` im Katalog (Vergleich über den Basisnamen, ohne Version und Extras), entfernt die Engine ihn aus den Vorschlägen und meldet in `warnings`, dass er in `catalog_packages` gehört.
- `extra_packages` darf ein Chat nie setzen: `open_project_draft` lehnt es ab (`invalid_draft`, `details.field = "extra_packages"`). Das Modell kennt das Feld nicht (es fehlt im Schema von Teil A). Aktualisiert ein Chat einen offenen Entwurf, bleiben die `extra_packages` aus der App erhalten, auch wenn der Chat sie nicht mitschickt. Der Knopf "Allow" in der App kopiert einen Namen aus `suggested_extra_packages` nach `extra_packages` (und entfernt ihn aus den Vorschlägen), über `update_draft`.
- Ein Rezept enthält nie `project_name`, `readme_intro`, `github.repo_name`, `github.description`, `github.license`, Pfade oder Befehle.

### 1.4 Bausteine (`template_options.addons`)

Die Grundlage ist immer reines Python. `addons` ist eine Liste von **Bausteinen**, die zusätzlich Code, Tests, README-Abschnitt und Pakete mitbringen (ein Rezept setzt dagegen nur Pakete, Ordner und Optionen). In der Oberfläche heißt das Feld „Add-ons" und „Bausteine"; „Module" wird bewusst nicht benutzt, weil es in Python eine Datei meint. Die Liste ist ungeordnet, Doppelte fallen weg, die Engine gibt sie in fester Reihenfolge zurück (`mcp_server`, `api`).

Bausteine in 0.5.0:
- `mcp_server`: MCP-Server mit dem Beispiel-Werkzeug `ping` (`server.py`) und einem Test, der den Server wirklich startet und sein Werkzeug abfragt. Startbefehl `<slug>-mcp`.
- `api`: kleine FastAPI-Schnittstelle mit `/health` (`api.py`), Test mit dem eingebauten Testclient, Start mit `uvicorn`. Startbefehl `<slug>-api`. Im Dockerfile hört sie auf `0.0.0.0`.

Die frühere Art `data_ml` gibt es nicht mehr; das Rezept `data-analysis` bleibt und setzt Pakete und die Ordner `data` und `notebooks`. Eingebaut ist nur `data-analysis`; die Bausteine `api` und `mcp_server` wählt man direkt, ein eigenes Rezept kann sie mitspeichern. Ein Rezept kann `addons` mitspeichern, es steht in `template_options`.

- `get_options` und `get_template_options` liefern `addons`: Liste von `{ id, ecosystem, label, detail, adds, auto_packages }` (`label`, `detail` und `adds` sind in `get_options` ein `LocalizedText`, im Chat nur Englisch; `detail` ist die Zeile zur Auswahl, `adds` sagt in ein bis zwei Sätzen, was der Baustein dem Projekt hinzufügt, und die App zeigt es, sobald er angehakt ist). `ecosystem` ist heute immer `"python"`; spätere Bausteine mit eigener Werkzeugkette (zum Beispiel React) tragen einen anderen Wert, damit das Schema nicht umgebaut werden muss. `get_options.defaults.addons` ist `[]`. Die Oberfläche pflegt keine eigene Liste der Bausteine.
- `auto_packages` sind Katalog-IDs, die der Baustein immer braucht (`mcp_server`: `["mcp"]`, `api`: `["fastapi", "uvicorn", "httpx2"]`). Die Engine setzt die Pakete aller gewählten Bausteine bei der Prüfung an den **Anfang** von `catalog_packages` und lässt sie dort nie doppelt stehen. Die Engine kennzeichnet nicht, ob ein Paket vom Baustein oder von der Person stammt. Die App rechnet es aus: eigene Pakete der Person = `catalog_packages` ohne die `auto_packages` der aktiven Bausteine. Schaltet die Person einen Baustein ab, bleibt jedes Paket, das ein anderer aktiver Baustein braucht.
- **Startbefehle:** Jeder gewählte Baustein bekommt einen eigenen Befehl (`<slug>-mcp`, `<slug>-api`). Der einfache Befehl `<slug>` (und `python -m <paket>`) startet bei keinem Baustein die Grundlage, bei genau einem diesen Baustein, bei zwei oder mehr zeigt er die Liste der Befehle und endet mit Exit-Code 2, damit nie zwei Programme in einem Prozess laufen (bei MCP gehört die Standardausgabe dem Protokoll). Das Docker-Image startet mit `api` immer `<slug>-api` und öffnet Port 8000; ein MCP-Server läuft lokal über stdio und wird im Image nicht gestartet.
- **Reopen:** `reopen_draft` geht nach einem Fehler in `validate`, `create_project`, `install_packages`, `install_frontend`, `verify_project`, `verify_frontend`, `verify_desktop` oder `init_git` (alles lokal). Ein schon angelegter Projektordner bleibt stehen und sperrt dasselbe Ziel (`target.exists`). **Ausnahme `install_packages` und `install_frontend`:** Dort darf derselbe Ordner weiterverwendet werden, solange sich nichts ändert, was Dateien erzeugt (Name, Beschreibung, Lizenz, Python-Version, Bausteine, CI, Docker-Datei, AGENTS.md, Ordner). Pakete, GitHub, Docker und die zu öffnenden Programme dürfen sich ändern. Die App schickt dazu `draft_id` bei `check_draft`; `generate` mit demselben Ziel überspringt dann `create_project`. Bei GitHub- und Docker-Schritten bleibt es bei `resume_not_possible`.
- **Elternordner:** `get_options.defaults.target_parent` ist der Ordner über dem zuletzt erfolgreich erzeugten Projekt, wenn er noch existiert und im Projektstamm (`project_root`) liegt, sonst der Projektstamm. Die Engine merkt ihn sich nach jedem erfolgreichen `generate` in `state.yaml` neben `local.yaml` (kein Teil der Einstellungen, `save_settings` berührt ihn nicht). Die Oberfläche speichert den Ordner nicht selbst.
- **Altes `kind`:** Entwürfe und gespeicherte Rezepte aus 0.4.0 tragen `template_options.kind`. Die Engine übersetzt es, ohne Fehler: `mcp_server` wird zu `["mcp_server"]`, `api` zu `["api"]`, `app` und `data_ml` zu `[]` (die Beispieldateien von `data_ml` entfallen). Gespeicherte Rezepte kommen in `get_options` bereits übersetzt an, die Antworten enthalten nie mehr `kind`. Ein unbekannter Wert von `kind` ergibt `invalid_draft` (`details.field = "template_options.kind"`).
- Ein unbekannter Baustein ergibt `invalid_draft` (`details.field = "template_options.addons"`).
- Die Bestätigungsseite zeigt gewählte Bausteine als eigenen Eintrag `addons` (Abschnitt 5.3); mit `dockerfile` und `api` sagt er, dass das Image die API startet.
- **Probelauf:** Er steckt im Ablauf: `verify_project` führt `pytest` aus, und beim Baustein `mcp_server` startet dieser Test den Server wirklich. Ein Server, der nicht startet, lässt die Erzeugung mit `step_failed` (Schritt `verify_project`) scheitern. Der CI-Probelauf (`tests/test_probe_real.py`) erzeugt reines Python, jeden Baustein allein und alle Bausteine zusammen, also N + 2 Läufe: die Zahl wächst mit den Bausteinen, nicht mit den Kombinationen.

### 1.5 Frontend-Bausteine (`template_options.frontend_addons`)

Wie `addons` für Python, aber für den Teil `frontend`. Die Grundlage ist das gewählte Rahmenwerk (`react`, `vue` oder `svelte`) mit TypeScript, Vite, Vitest und Biome. Jedes Rahmenwerk hat seine eigene Vorlage (`template_frontend/<id>/`). `frontend_addons` ist eine Liste von IDs und ein **eigenes Feld**: `addons` bleibt rein Python, alte Entwürfe und Rezepte ändern sich nicht.

Bausteine:
- `react_router`: Paket `react-router`, ein Router in `App.tsx` mit Startseite und Info-Seite samt Links, ein Test, der durch einen Link klickt.
- `vue_router` (seit 0.8.0, nur `vue`): Paket `vue-router`, `src/router.ts` mit Startseite und Info-Seite (`src/views/`), `RouterLink` in `App.vue`, ein Test, der durch einen Link klickt.
- `tailwind` (alle Rahmenwerke): Pakete `tailwindcss` und `@tailwindcss/vite` (Entwicklungspakete), das Vite-Plugin, `@import "tailwindcss";` in `index.css` (Vue: `style.css`, Svelte: `app.css`) und Tailwind-Klassen in der Beispielseite.
- `tanstack_query` (seit 0.9.0, alle Rahmenwerke): das Paket des Rahmenwerks (`@tanstack/react-query`, `@tanstack/vue-query` oder `@tanstack/svelte-query`), `src/queryClient.ts` mit `createQueryClient()`, `src/api.ts` mit einer Abruffunktion, ein kleines Beispiel (`Greeting.tsx`, `GreetingText.vue` oder `Greeting.svelte`), das einen Text per Query lädt, und zwei Tests für Lade- und Fehlerzustand. Die Tests laufen ohne Netz: React und Svelte reichen eine Abruffunktion und einen Client mit `retry: false` und `gcTime: 0` in `App` hinein, Vue ersetzt `src/api.ts` mit `vi.mock`. Der Baustein hat kein eigenes `node_min`.
- `playwright` (seit 0.9.0, alle Rahmenwerke): Paket `@playwright/test` (Entwicklungspaket, `node_min` bleibt leer), `playwright.config.ts` (baut die Seite und liefert sie mit `vite preview --port 4173 --strictPort` aus, `reuseExistingServer: false`), ein Beispieltest `e2e/app.spec.ts`, das Skript `test:e2e`. Vitest schließt `e2e/**` aus (`configDefaults.exclude` bleibt erhalten), `playwright.config.ts` und `e2e/` stehen in `tsconfig.node.json` (bei Svelte prüft das Build-Skript sie zusätzlich mit `tsc -p tsconfig.node.json`), Biome ignoriert `playwright-report` und `test-results`, `.gitignore` und `.dockerignore` kennen beide Ordner und `e2e/`. **Rib lädt keinen Browser:** Der Nutzer führt einmal `npx playwright install chromium` aus (steht in README, `AGENTS.md` und im Katalogtext `adds`). Die E2E-Tests sind **nicht** Teil der erzeugten CI; die App zeigt das sichtbar an der CI-Option, wenn der Baustein gewählt ist. Die Probe führt den Browsertest nur unter Linux aus, unter Windows und macOS listet sie die Tests nur auf; der `webServer`-Befehl mit `&&` ist unter Windows deshalb nicht live getestet.

Regeln:
- Ohne `frontend` ist ein nicht leeres `frontend_addons` ungültig (`invalid_draft`, `details.reason_key` ist `draft.option_needs_frontend`); eine leere Liste ist erlaubt. Eine unbekannte ID, eine Python-ID oder ein Baustein, der zum gewählten `frontend_framework` nicht passt, ist `invalid_draft` mit `details.field = "template_options.frontend_addons"`. Die Engine sortiert die Liste in der Reihenfolge des Katalogs; eine doppelte ID zählt einmal (wie bei `addons`).
- `get_options` und `get_template_options` liefern `frontend_addons`: Liste von `{ id, label, detail, adds, frameworks, node_min }`. `label`, `detail`, `adds` verhalten sich wie bei `addons` (`LocalizedText` in der App, nur Englisch im Chat). `frameworks` sind die `id`s aus `frontend_frameworks`, mit denen der Baustein läuft (heute immer `["react"]`); die App zeigt einen Baustein nur, wenn das gewählte Rahmenwerk dabei ist, und entfernt gewählte Bausteine, die nach einem Wechsel des Rahmenwerks nicht mehr passen. `node_min` ist die Mindestversion von Node für diesen Baustein oder `null`. `get_options.defaults.frontend_addons` ist `[]`.
- **Node:** Die Mindestversion fürs Projekt ist die höchste aus dem Rahmenwerk und den gewählten Bausteinen. Sie steht in `package.json` (`engines`), in der README und in der Prüfseite (Eintrag `frontend`). Die Engine liest nie eine Zahl aus der App. **Stand 0.7.1:** Für React ist das `22.22.2`, bestimmt durch `jsdom` 31 im Test (`engines`: `^22.22.2 || ^24.15.0 || >=26`); mit Node 22.12 bricht `vitest` beim Laden von `jsdom` ab (am 20.12.2026 nachgestellt). `react-router` verlangt `22.22.0` und hebt das Minimum deshalb nicht an. Die Zahl ist eine einzelne Untergrenze: Node 24.0 bis 24.14 würde die Prüfseite durchlassen, obwohl `jsdom` dort `24.15` verlangt. Das ist eine bekannte Lücke.
- **Svelte (0.8.0):** Es gibt keinen Router-Baustein, weil Svelte ohne SvelteKit keinen offiziellen Router hat. Die Vorlage nutzt TypeScript `~6.0` (`svelte-check` braucht mit TypeScript 7.1 ein Zusatzpaket) und `svelte-check` im Bauschritt: `build` ist `svelte-check --tsconfig ./tsconfig.app.json && vite build`. Tests laufen mit `@testing-library/svelte` und dessen Vite-Plugin `svelteTesting()`; Biome prüft `.svelte` mit demselben Schalter wie bei Vue.
- **Vue (0.8.0):** Die Vorlage nutzt TypeScript `~6.0` (nicht 7), weil `vue-tsc` 3.4 mit TypeScript 7 abstürzt (`ERR_PACKAGE_PATH_NOT_EXPORTED`, am 20.12.2026 nachgestellt). Biome prüft `.vue`-Dateien nur mit `html.experimentalFullSupportEnabled`; ohne den Schalter meldet es Importe, die nur im Template benutzt werden, fälschlich als ungenutzt. Der Schalter ist von Biome als experimentell gekennzeichnet. Die Engine ruft weiter nur `npm install`, `npm run lint`, `npm test` und `npm run build` auf; bei Vue ist `build` gleich `vue-tsc -b && vite build`, die Typprüfung läuft also im Bauschritt.
- Bausteine bringen npm-Pakete über die `package.json` der Vorlage mit; eine eigene Paketliste und `catalog_packages` gelten nicht für das Frontend.
- Die Oberfläche zeigt die Bausteine in der Karte „Frontend“, nur mit dem Teil `frontend`. Ohne `frontend` sendet die App `frontend_addons: []`. Das Chat-Schema (Teil A) kennt das Feld, mit den IDs als Aufzählung.
- Die Texte der AGENTS.md (`agents_md`) nennen die gewählten Bausteine, damit ein Programmiermodell Seiten als Routen anlegt und mit Klassen gestaltet.

### 1.6 Docker mit Frontend (seit 0.8.0)

`dockerfile`, `docker_build` und `docker_push` funktionieren auch ohne `python`. Ein Projekt mit nur einem Teil hat ein Image `<slug>`, gebaut aus dem Projektordner. Mit beiden Teilen gibt es zwei Images: `<slug>` (Python, aus dem Projektordner, wie bisher) und `<slug>-frontend` (aus `frontend/`). Beim Push entsteht je Image und je Ziel eine Adresse: `ghcr.io/<konto>/<repo>[-frontend]:latest` und `<docker_hub_user>/<slug>[-frontend]:latest`. Der Schritt `build_docker_image` baut erst das Python-, dann das Frontend-Image; `push_docker_image` arbeitet je Image und dann je Ziel (ghcr.io vor Docker Hub).

- Das Frontend-Dockerfile baut die Seite mit Node (`npm ci`, `npm run build`; Hauptversion aus `node_min`) und liefert sie mit `nginxinc/nginx-unprivileged` auf Port 8080 aus. `nginx.conf` leitet unbekannte Pfade auf `index.html` (Einzelseiten-Apps). Den `/api`-Proxy des Entwicklungsservers gibt es im Image nicht: Die Adresse der API legt fest, wer das Image betreibt.
- Die Dateien liegen in der Vorlage `template_frontend/_docker` (für alle Rahmenwerke gleich) und entstehen nur mit `dockerfile`.
- Antwort auf `generate` und `resume`: `local_image` bleibt das erste Image, neu ist `local_images` (alle lokal gebauten Namen). `image_ref` bleibt die erste Adresse, `image_refs` listet alle.
- Nicht automatisch geprüft: Ein echter `docker build` des Frontend-Images läuft in der Testumgebung nicht (kein Docker). `npm ci` und `npm run build` sind durch die Probeläufe gedeckt, der nginx-Teil ist Standard.

### 1.7 Projekt-Manifest `.rib/manifest.json` (seit 0.9.0)

Rib schreibt in jedes neue Projekt die Datei `.rib/manifest.json` (im Projektordner, auch bei Projekten mit Frontend-Unterordner) und nimmt sie in den ersten Commit auf. Sie ist die Grundlage für die spätere Projektübersicht und das Nachrüsten: Ein Rib-Projekt ist ein Ordner mit einem lesbaren Manifest. Ältere Projekte haben keines und werden nicht erkannt.

Felder:
- `schema_version` (Zahl: `1`, mit dem Teil `node`, `rust` oder `go` `2`, mit `java` oder `kotlin` `3`). Rib liest bis `3` und schreibt immer die älteste Version, die das Projekt fasst, damit ein älteres Rib Python- und Frontend-Projekte weiter versteht. Spätere Versionen müssen ältere Manifeste lesen.
- `rib_version` (Text oder `null`, wenn die Paketdaten fehlen) und `template_revision` (die Revision der Vorlage beim Erzeugen).
- `render`: Eingaben des Renderns, die nicht im Entwurf stehen (`year`, `uv_build_range`).
- `options`: nur das, was das Projekt beschreibt: `ecosystems`, `project_name`, `readme_intro`, `template_options`, `catalog_packages`, `extra_packages`, `folders`; seit 0.12.0 bei neuen Projekten auch `description` (Kurzbeschreibung) und `license` (Lizenz-ID oder `null`, Abschnitt 5.10). Nicht darin: Repository-Name, Sichtbarkeit, Inhabername, Docker-Hub-Name, `docker_build`/`docker_push`, zu öffnende Programme, Preset.
- `files`: relativer Pfad (immer mit `/`) zu SHA-256 für jede Datei, die die Vorlage erzeugt hat (bei Projekten mit beiden Teilen mit `frontend/...`). Zeilenenden `\r\n` werden vor dem Hashen zu `\n`, damit ein Windows-Checkout mit `autocrlf` weiter passt. Erzeugte Dateien (`.git`, `.venv`, `node_modules`, `dist`, Lock-Dateien, die erst nach dem Rendern entstehen) und das Manifest selbst stehen nicht in der Liste.

Regeln:
- **Nie etwas Maschinengebundenes:** kein absoluter Pfad, kein Benutzername, kein GitHub- oder Docker-Hub-Name, keine Remote-URL, kein Token. Die Datei wird mit ins Git eingecheckt und kann öffentlich werden.
- Geschrieben wird sie am Ende des Schritts `create_project` (nach dem Rendern und nach der Lizenzdatei). Vor dem ersten Commit (`init_git`) nimmt Rib die Hashes der gelisteten Dateien noch einmal neu auf, weil `uv add` die `pyproject.toml` nach dem Rendern verändert; es kommen dabei keine Dateien hinzu.
- Das Frontend-Biome ignoriert `.rib` (`"!.rib"` in `biome.json`), weil die Datei von Rib geschrieben wird.
- Das Manifest ändert den Vertrag der Anfragen nicht. Eine Projektübersicht und ein Update, die es auswerten, kommen in späteren Versionen.

### 1.8 Desktop-App mit Tauri (`ecosystems: ["desktop"]`, seit 0.14.0)

Der dritte Teil neben `python` und `frontend`: Ribs erzeugte Projekte bekommen eine Desktop-Hülle (Tauri 2, Rust), die das Frontend in einem eigenen Fenster zeigt. Ribs eigene App ist davon nicht berührt. Nicht Teil von 0.14.0: eine Python-Engine als Sidecar (die API läuft im Fenster nicht von allein), ein Release-Workflow für die Hülle, Signierung.

- **Regeln:** `desktop` verlangt `frontend` (sonst `invalid_draft`, `details.field = "ecosystems"`, `details.reason_key = "draft.desktop_needs_frontend"`). `template_options.desktop_identifier` gibt es nur mit `desktop` (sonst `draft.option_needs_desktop`). Ohne den Teil ist das Feld `null`.
- **Kennung** (`desktop_identifier`): Domain-Schreibweise, mindestens zwei Teile mit Punkt, jeder Teil aus Kleinbuchstaben, Ziffern und Bindestrichen, beginnt mit einem Buchstaben und endet nicht mit einem Bindestrich; höchstens 100 Zeichen; die Standardkennung `com.tauri.dev` ist verboten (`tauri build` lehnt sie ab). Sonst `invalid_draft` mit `details.reason_key = "draft.desktop_identifier_invalid"`. Fehlt sie oder ist leer, leitet die Engine `com.example.<slug>` ab; die geprüfte Kennung steht in der Antwort von `check_draft` und im Entwurf. Bei „Neues Projekt mit diesem Setup“ (`project_as_draft`) kopiert die Engine die Kennung des alten Projekts **nicht**: Die Antwort enthält kein `desktop_identifier`, die neue Kennung wird aus dem neuen Namen abgeleitet.
- **Ordner:** Die Dateien des Teils liegen im Ordner des Frontends: `src-tauri/` im Projektordner (nur Frontend plus Desktop) oder `frontend/src-tauri/` (mit Python). `npm run tauri dev` läuft immer im Ordner des Frontends. Ein eigener Ordner `src-tauri` ist ohne Python in `folders` verboten (`invalid_draft`).
- **Dateien** (Vorlage `template_frontend/_desktop`, für alle Rahmenwerke gleich): `Cargo.toml`, `build.rs`, `tauri.conf.json`, `capabilities/default.json`, `src/main.rs`, `src/lib.rs`, die Symbole `32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.png`, `icon.icns`, `icon.ico` (neutrale Platzhalter; `npm run tauri icon` ersetzt sie). Der Rust-Name (`crate_name`) ist der Slug mit Unterstrichen, bei Rust-Schlüsselwörtern und Namen, die Cargo oder die Standardbibliothek belegen (`type`, `test`, `core`, `build` …), mit dem Präfix `app_`.
- **Änderungen an Dateien des Frontends** (nur mit `desktop`): `package.json` bekommt das Skript `tauri` und `@tauri-apps/cli` (`^2`); `vite.config.ts` den festen Port 1420 (der Standard von Tauri; Ribs eigene App und ein gewöhnliches `vite` benutzen 5173) mit `strictPort`, `clearScreen: false` und `watch.ignored` für `src-tauri` (der Port steht auch als `devUrl` in `tauri.conf.json`); `biome.json` schließt `src-tauri` aus; `.dockerignore` (mit `dockerfile`) und `.gitignore` (`**/src-tauri/target/`, `**/src-tauri/gen/`) ebenso. README und `AGENTS.md` nennen den Befehl, die lange erste Kompilierung und dass die CI den Rust-Teil nicht prüft.
- **Prüfung** (Abschnitt 5.3, Eintrag `desktop`): `cargo` und `rustc` müssen da sein und mindestens `get_options.desktop.rust_min` haben. Die Zahl steht in `catalog.json` und folgt der Regel von Tauri 2.12 („stabile Version minus 3“, steigt mit Minor-Versionen von Tauri); die Prüfung ist eine Vorabwarnung, den letzten Beweis liefert `verify_desktop`. Dazu die Systemwerkzeuge: macOS `xcode-select -p`; Linux `pkg-config` mit `webkit2gtk-4.1`, `gtk+-3.0`, `librsvg-2.0`, `openssl`, `ayatana-appindicator3-0.1`; Windows nicht prüfbar (Warnung). Rib installiert nie etwas.
- **Schritt `verify_desktop`** (Abschnitt 2.3): `cargo check --target-dir <temporärer Ordner>` im Ordner `src-tauri`, nach `verify_frontend` (die gebaute Seite `dist` wird gebraucht). Dabei entsteht `Cargo.lock` im Projekt (wird mit eingecheckt, steht nicht im Manifest). Die Bauordner entstehen in einem temporären Ordner, den Rib danach wieder löscht, damit das Projekt klein bleibt; das erste `npm run tauri dev` kompiliert deshalb noch einmal. Zeitgrenze 40 Minuten. Dauer und Größe sind **nicht** Teil des Vertrags. Gemessen im Workflow „Probe desktop“ am 22.12.2026 (frische Läufer, Rust 1.100, Tauri 2.13): `cargo check` in 84 bis 210 Sekunden (Linux 84, macOS 107, Windows 210), der temporäre Bauordner bis 603 MB (macOS), 861 MB (Windows) und 1073 MB (Linux); ein `npm run tauri dev` belegt danach etwa 2,0 GB in `src-tauri/target/` (Mac, von Hand gemessen). Die Zeitgrenze von 40 Minuten liegt weit darüber.
- **Manifest und Vergleich:** `Cargo.lock` und `target/` stehen nicht in der Liste `files`. `Cargo.toml` und `tauri.conf.json` verhalten sich wie jede Datei: Hat der Nutzer sie geändert, sind sie `yours` und werden nie überschrieben. Der Vergleich mit der Vorlage (5.7) und „Aus der Vorlage übernehmen“ (5.9) benutzen die im Manifest gespeicherte Kennung.
- `get_options.desktop` und `get_template_options.desktop`: `{ label, detail, adds, rust_min }` (in der App `LocalizedText`, im Chat Englisch).

### 1.9 Backend-Sprachen (seit 0.18.0)

Ein Projekt hat höchstens **eine** Backend-Sprache: `python`, `node` (TypeScript auf Node.js), `rust` oder `go`. Verstoß: `invalid_draft`, `details.field = "ecosystems"`, `details.reason_key = "draft.one_backend"`. Was für „Python neben einem Frontend“ gilt, gilt für jede Backend-Sprache: Backend im Hauptordner, Frontend in `frontend/`, CI je Teil ein Auftrag, zwei Docker-Images (`<slug>`, `<slug>-frontend`), API auf Port 8000, mit API-Baustein leitet der Dev-Server `/api` dorthin.

- `get_options` liefert `backends`: Liste von `{ id, label, detail, node_min }` in fester Reihenfolge. Die Oberfläche zeigt sie als Gruppe „Backend“, aus der höchstens eine gewählt ist.
- **Bausteine** stehen weiter in `template_options.addons`; `ecosystem` sagt, zu welcher Sprache sie gehören. Ohne diese Sprache: `invalid_draft` mit `details.reason_key` = `draft.option_needs_<sprache>`.
- **Nur Python:** `python_version`, `precommit`. Die Paketfelder gelten seit 0.20.0 für jedes Backend (Abschnitt 1.11).
- **`node`:** `package.json` (ESM, npm), `tsconfig.json`, `biome.json`, `src/`, `tests/` (Vitest). Node führt die `.ts`-Dateien selbst aus, es gibt keinen Build. Ohne Frontend verlangt das Projekt Node `^22.18.0 || ^24.12.0 || >=26`, mit Frontend das höhere der beiden Minima.
- **Baustein `hono`:** `src/app.ts` mit `/health`, `src/server.ts`, ein Test ohne offenen Port, die Pakete `hono` und `@hono/node-server`, die Skripte `api` und `dev`. Mit `dockerfile` startet das Image die API.
- **Schritte:** `install_packages` führt `npm install` aus, `verify_project` `npm run lint`, `npm run typecheck`, `npm test`. Keine neuen Schrittnamen.
- **Bestätigungsseite:** eigener Eintrag `backend` mit den Meldungen `backend.ok`, `backend.node_missing`, `backend.node_too_old`, `backend.npm_missing` (wie `frontend.*`).
- **Prüfungen** (5.18 bis 5.20) heißen `node lint`, `node typecheck`, `node test`.
- **Nachrüsten:** `hono` in ein Node-Projekt; Frontend und Desktop auf ein Node-Projekt wie bei Python. Ein Backend auf ein reines Frontend bleibt `needs_move`. Neuer Grund: `addon_needs_node`. Eine vom Nutzer geänderte `package.json` wird im Hauptordner ergänzt (nur neue Einträge in `engines`, `scripts`, `dependencies`, `devDependencies`); ginge dabei etwas Eigenes verloren, steht sie unter `by_hand`.
- **`rust`:** `Cargo.toml` (Edition 2024, eigener Workspace, `frontend/` ausgenommen), `src/lib.rs`, `src/main.rs`, `tests/`. Verlangt Rust 1.85 oder neuer samt Clippy und rustfmt. Wäre der Name für Cargo unbrauchbar (Schlüsselwort, `test`, `core`, `std`, `api` …), heißt das Paket `app_<name>`.
- **Baustein `axum`:** zweites Programm `src/bin/api/` (`/health`, Test ohne offenen Port), Start mit `cargo run --bin api`. Er fügt nur Dateien und Pakete hinzu. Mit `dockerfile` startet das Image die API.
- **Schritte bei `rust`:** `install_packages` führt `cargo fetch` aus, `verify_project` `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`; dieselben Namen (`cargo fmt`, `cargo clippy`, `cargo test`) tragen die Prüfungen in 5.18 bis 5.20.
- **Bestätigungsseite bei `rust`:** Eintrag `backend` mit `backend.rust_ok` (`rust`), `backend.rust_missing` (`required`), `backend.rust_too_old` (`found`, `required`), `backend.rust_components_missing`.
- **Nachrüsten bei `rust`:** `axum` in ein Rust-Projekt, Grund `addon_needs_rust`. Eine vom Nutzer geänderte `Cargo.toml` wird mit `cargo add` ergänzt; setzt sie ein Paket anders, steht sie unter `by_hand`. `installs` enthält `{ "tool": "cargo", "packages": [...] }`; leere `packages` heißt: nur `cargo fetch`.
- **`go`:** `go.mod` (mit `ignore ./frontend`), `main.go`, `greeting.go`, `greeting_test.go` im Hauptordner. Nur die Standardbibliothek. Verlangt Go 1.25 oder neuer. Der Modulname ist der Slug; wäre er für Go unbrauchbar (`api`, `cmd`, `std` …), heißt er `app-<slug>`.
- **Baustein `nethttp`:** zweites Programm `cmd/api/` (`/health`, Test ohne offenen Port), Start mit `go run ./cmd/api`. Er fügt nur Dateien hinzu. Mit `dockerfile` startet das Image die API.
- **Schritte bei `go`:** `install_packages` führt `go mod download` aus, `verify_project` `gofmt -d`, `go vet ./...`, `go test ./...`; die Prüfungen in 5.18 bis 5.20 heißen `go fmt`, `go vet`, `go test`. `gofmt` bekommt die Go-Dateien und -Ordner des Backends einzeln, damit es `frontend/` nicht durchsucht.
- **Bestätigungsseite bei `go`:** Eintrag `backend` mit `backend.go_ok` (`go`), `backend.go_missing` (`required`), `backend.go_too_old` (`found`, `required`).
- **Nachrüsten bei `go`:** `nethttp` in ein Go-Projekt, Grund `addon_needs_go`. `go.mod` wird dabei nicht angefasst.

### 1.10 Postgres-Datenbank (seit 0.19.0)

`template_options.postgres` ist ein Baustein für alle Backend-Sprachen. Er bleibt beim Wechsel der Sprache erhalten und ist ohne Backend nicht erlaubt.

- **Dateien:** `compose.yaml` (Postgres, Port nur auf `127.0.0.1`, mit `POSTGRES_PORT` überschreibbar; Standardpasswort nur für die lokale Entwicklung), `DATABASE_URL` in `.env.example`, ein Abschnitt im README, je Sprache eine Verbindungsdatei und ein Test, der ohne `DATABASE_URL` übersprungen wird.
- **Treiber:** Python `psycopg[binary]` (`uv add`), Node `pg`, Rust `tokio-postgres` (braucht zum Kompilieren keine Datenbank), Go `pgx` v5 (`go get`).
- **Mit `dockerfile`:** `compose.yaml` enthält auch die App; hat sie einen API-Baustein, ist ihr Port nur auf `127.0.0.1` erreichbar (`APP_PORT`).
- **Docker** ist zum Anlegen nicht nötig. Die Fertig-Seite nennt `docker compose up -d`.
- **Projektkarte:** `extras` kann `postgres` enthalten.
- **Nachrüsten:** nur über 5.18/5.19 (`options`), nicht über 5.8, weil ein Treiber installiert wird.

#### 1.10.1 SQLite-Datenbank (seit 0.23.0)

`template_options.sqlite` ist unabhängig von `postgres`: eines, beide oder keines. SQLite hat immer eigene Namen, auch allein.

- **Dateien:** je Sprache eine Verbindungsdatei (`sqlite.py`, `src/sqlite.ts`, `sqlite/sqlite.go`, `src/sqlite.rs`, `app/sqlite/SqliteDatabase`) und ein Test, der auf einer temporären Datei läuft; `SQLITE_PATH` in `.env.example` (ohne die Variable: `data/app.sqlite`); `*.sqlite` in `.gitignore` und `.dockerignore`; ein Abschnitt im README. Keine `compose.yaml`. Das Programm legt den Ordner der Datei selbst an.
- **Treiber:** Python `sqlite3` und Node `node:sqlite` (eingebaut; Node meldet dabei „experimental“), Rust `rusqlite` mit `bundled` (braucht Rust 1.89 statt 1.85), Go `modernc.org/sqlite` (ohne C-Compiler), Java und Kotlin `org.xerial:sqlite-jdbc`.
- **Mit `postgres`:** Das README sagt in zwei Sätzen, wofür welche Datenbank gedacht ist.
- **Projektkarte:** `extras` kann `sqlite` enthalten.
- **Nachrüsten:** wie `postgres` über 5.18/5.19 (`options`).

### 1.11 Pakete bei allen Backend-Sprachen (seit 0.20.0)

`catalog_packages`, `suggested_extra_packages` und `extra_packages` gelten für jedes Backend. Ohne Backend müssen sie leer sein (`draft.option_needs_backend`).

- **Katalog:** jeder Eintrag von `get_options.catalog` hat `ecosystem` (`python`, `node`, `rust`, `go`, `java`, `kotlin`). Die Oberfläche zeigt nur die Einträge des gewählten Backends. IDs: Python wie bisher, sonst mit Vorsatz `npm:`, `crate:`, `go:`. Außer bei Python gibt `package` den Installationsnamen an (bei Go der Modulpfad), bei Rust zusätzlich optional `features`. Eine ID der falschen Sprache: `unknown_package`.
- **Eigene Namen:** Node `name` oder `@scope/name`, Rust Crate-Name, Go Modulpfad; jeweils optional `@version` (Go: `@v1.2.3`). Nie Links, Optionen oder Pfade.
- **Installieren:** Node `npm install`, dann die Pakete (`--save-dev` für `dev`); bringt ein eigenes Paket keine Typen mit und gibt es `@types/...`, wird das mit installiert. Rust `cargo add` je Katalogpaket mit seinen `features`, eigene zusammen. Go `go get` **nach** einem etwaigen `go mod tidy` (Postgres), danach nur `go mod download`, weil `tidy` ungenutzte Pakete wieder entfernen würde.
- **Bestätigungsseite:** Eintrag `packages` (bei Node, Rust, Go nur, wenn etwas gewählt ist). Eigene Namen werden mit `npm view`, `cargo info` bzw. `go list -m` nachgefragt; unbekannt: `packages.unresolvable` / `packages.unresolvable_suggest`. Ohne Programm oder Netz blockiert nichts.
- **Manifest und Aktualisieren:** Bei Node und Rust behält das Manifest für `package.json` bzw. `Cargo.toml` die Prüfsumme der Vorlage, wenn Pakete gewählt sind. Die Datei gilt damit als geändert: „Neuerungen übernehmen“ ersetzt sie nie, Nachrüsten ergänzt sie. `go.mod` wird ohnehin nie ersetzt.
- **Nachrüsten** bietet seit 0.23.0 eine Paketauswahl (Abschnitt 5.18.1). Bei Rust bekommt ein Katalogpaket, das auch die Vorlage braucht (z. B. `tokio`), nur die fehlenden `features`.

### 1.12 Java und Kotlin (seit 0.21.0)

`java` ist die fünfte Backend-Sprache. Es gelten die Regeln aus 1.9 und 1.10.

- **Vorlage:** Gradle mit Kotlin-DSL (`build.gradle.kts`), Gradle-Wrapper liegt im Projekt (`./gradlew`, unter Windows `gradlew.bat`), ein installiertes Gradle ist nicht nötig. `src/main/java/app/`, Tests mit JUnit unter `src/test/java/app/`, Formatprüfung mit Spotless.
- **Verlangt** ein JDK 25 oder neuer (`javac`). `get_options.backends` nennt für `java` das Feld `java_min`.
- **Baustein `javalin`:** API mit `/health` unter `app/api/`, Test ohne fest belegten Port, Start mit `./gradlew api`. Mit `dockerfile` startet das Image die API. Grund beim Nachrüsten ohne Java: `addon_needs_java`.
- **Postgres:** JDBC-Treiber `org.postgresql:postgresql`; der Datenbanktest wird ohne `DATABASE_URL` übersprungen.
- **Schritte:** `install_packages` führt `./gradlew classes testClasses` aus, `verify_project` `./gradlew check`; die Prüfung in 5.18 bis 5.20 heißt `gradle check`.
- **Bestätigungsseite:** Eintrag `backend` mit `backend.java_ok` (`java`), `backend.java_missing` (`required`), `backend.java_too_old` (`found`, `required`).
- **Manifest:** `schema_version` 3, damit ein älteres Rib Java-Projekte nicht falsch liest.
- **Nachrüsten:** `javalin` und Postgres in ein Java-Projekt. Eine geänderte `build.gradle.kts` wird nur um neue Abhängigkeiten und Aufgaben ergänzt; alles andere steht unter `by_hand`.
- **`kotlin`** ist die sechste Backend-Sprache und folgt denselben Regeln: Quellen unter `src/main/kotlin/app/`, Tests mit `kotlin.test`, Formatprüfung mit ktlint über Spotless, JDK 25, Manifest-Schema 3. Baustein `ktor` (statt `javalin`, Netty), Grund beim Nachrüsten `addon_needs_kotlin`. Die Meldungen `backend.java_*` gelten für beide Sprachen. `--enable-native-access=ALL-UNNAMED` steht in `build.gradle.kts` und im Dockerfile.
- **Pakete:** wie in 1.11. Katalog-IDs `java:…` und `kotlin:…`, `package` ist `group:artifact:version`. Eigene Namen: `group:artifact` oder `group:artifact:version`; ohne Version nimmt Rib beim Anlegen die neueste fertige Version von Maven Central (nur der Paketname geht an `repo1.maven.org`). Rib trägt die Pakete in den Block `dependencies` von `build.gradle.kts` ein (`implementation`, bei `dev` `testImplementation`); das Manifest behält für die Datei die Prüfsumme der Vorlage. „Gibt es nicht“ meldet die Bestätigungsseite nur, wenn Maven Central das sicher sagt; ohne Netz blockiert nichts, das Nachschlagen der Version schlägt dann beim Installieren fehl.

### 1.13 Pakete fürs Frontend (seit 0.23.0)

| Feld | Regel |
|---|---|
| `frontend_catalog_packages` | Katalog-IDs `web:…`, ohne Dubletten; jedes Paket muss zum `frontend_framework` passen (`unknown_package`). Darf auch ein Chat setzen |
| `frontend_extra_packages` | eigene npm-Namen, optional `@version`, höchstens 20, **nur aus der App** (bei einem Chat `invalid_draft`; bei einem Chat-Update bleiben die der App erhalten, solange das Frontend bleibt) |

- Beide Felder verlangen den Teil `frontend`, auch ohne Backend (`draft.option_needs_frontend`). Ein Frameworkwechsel lässt unpassende Katalogpakete ungültig werden; die App nimmt sie heraus.
- **Katalog:** Einträge mit `ecosystem` `frontend` tragen zusätzlich `frameworks`. Sie gehören nie in `catalog_packages`.
- **Installieren:** im Schritt `install_frontend` nach `npm install`; eigene Namen ohne Typen bekommen `@types/…`, falls es das gibt. Das Manifest behält für die `package.json` des Frontends die Prüfsumme der Vorlage.
- **Bestätigungsseite:** eigener Eintrag `frontend_packages` (nur wenn etwas gewählt ist), Schlüssel wie bei `packages`; eigene Namen werden mit `npm view` nachgefragt. Nennt ein eigenes Paket in seinen `peerDependencies` nur andere Frameworks (React, Vue, Svelte) als das gewählte, ist der Eintrag `warning` mit dem Schlüssel `packages.wrong_framework` (`packages`, `framework`); erzeugt wird trotzdem.
- **Setups** speichern die Katalog-IDs (nur wenn welche gewählt sind), nie eigene Namen. `project_as_draft` nimmt beide Listen aus dem Manifest.
- **Nachrüsten** bietet seit 0.23.0 eine Paketauswahl (Abschnitt 5.18.1). Hat ein Projekt Frontend-Pakete, werden neue Einträge der Vorlage in die `package.json` des Frontends eingefügt statt unter `by_hand` zu landen.

## 2. Statusobjekte

### 2.1 Zustand eines Entwurfs (`draft.status`)

| Wert | Bedeutung |
|---|---|
| `open` | bearbeitbar, vom Chat und von der App |
| `running` | Erzeugung läuft, nicht mehr änderbar |
| `failed_resumable` | Teilfehler, kann fortgesetzt werden |
| `completed` | fertig |
| `discarded` | verworfen |
| `expired` | Ablaufzeit überschritten |

### 2.2 Ausführungszustand (`state`)

`VALIDATED`, `LOCAL_CREATED`, `PACKAGES_INSTALLED`, `VERIFIED`, `GIT_COMMITTED`, `GITHUB_CREATED`, `GIT_PUSHED`, `IMAGE_BUILT`, `IMAGE_PUSHED`, `COMPLETED`. Dazu die Wartezustände `github_pending` und `image_push_pending` (lokales Projekt steht, Teilschritt fehlt, eigener zweiter Versuch). Das Öffnen der Programme gehört nicht zum Kernzustand.

### 2.3 Schritte (nach Namen, nie nach Nummer)

| `step` | Aktion | Ergebnis-Zustand | optional |
|---|---|---|---|
| `validate` | Vorprüfung | `VALIDATED` | nein |
| `create_project` | Ordner anlegen, Vorlage erzeugen | `LOCAL_CREATED` | nein |
| `install_packages` | `uv add`, `uv lock`, `uv sync` | `PACKAGES_INSTALLED` | ja (`python`) |
| `install_frontend` | `npm install` im Frontend-Ordner (erzeugt `package-lock.json`, wird mit eingecheckt) | `PACKAGES_INSTALLED` | ja (`frontend`) |
| `verify_project` | pytest, Ruff, `ty` | `VERIFIED` | ja (`python`) |
| `verify_frontend` | `npm run lint` (Biome), `npm test` (Vitest), `npm run build` | `VERIFIED` | ja (`frontend`) |
| `verify_desktop` | `cargo check` im Ordner `src-tauri` (Abschnitt 1.8) | `VERIFIED` | ja (`desktop`) |
| `init_git` | `git init`, erster Commit; mit `precommit` danach die Hooks einschalten (Abschnitt 5.19, „Hooks“; Fehler dabei sind nur eine Warnung) | `GIT_COMMITTED` | nein |
| `create_github_repo` | `gh repo create` | `GITHUB_CREATED` | ja (`github.create`) |
| `push_initial_commit` | Push des ersten Commits | `GIT_PUSHED` | ja (`github.push`) |
| `build_docker_image` | `docker build` | `IMAGE_BUILT` | ja (`docker_build` oder `docker_push`) |
| `push_docker_image` | je Ziel `docker tag`, `docker push` | `IMAGE_PUSHED` | ja (`docker_push` nicht leer) |
| `open_apps` | Programme öffnen | kein Kernzustand | ja |

Das Frontend baut die Schrittanzeige aus der Liste `steps` der Engine (Abschnitt 6), nicht aus festen Nummern.

## 3. Teil A: MCP (Chat zur Engine)

Transport: `stdio`. Genau vierzehn Werkzeuge für das Modell, dazu drei nur für die Karte (Abschnitt 3.6). Es gibt kein `generate` und kein `template_url`; ein neues Projekt entsteht nur, wenn der Nutzer den Entwurf in der App oder auf der Karte (Abschnitt 3.10) bestätigt. Die Werkzeuge für vorhandene Projekte (Abschnitte 3.4 und 3.5) sind aus, bis der Nutzer sie einschaltet.

### 3.1 `get_template_options()`

Antwort:

| Feld | Inhalt |
|---|---|
| `contract_version` | `"0.8"` |
| `template_revision` | Commit-Hash der Vorlage |
| `schema` | JSON-Schema des Entwurfs mit Beschreibungen, Standardwerten, Abhängigkeiten, Konflikten |
| `backends` | Backend-Sprachen: `id`, `label`, `detail` (seit 0.22.0 auch im Chat) |
| `addons` | Bausteine: `id`, `ecosystem`, `label`, `detail`, `adds`, `auto_packages` (Abschnitt 1.4) |
| `frontend_addons` | Bausteine des Frontends: `id`, `label`, `detail`, `adds`, `frameworks`, `node_min` (Abschnitt 1.5) |
| `frontend_frameworks` | Rahmenwerke des Frontends: `id`, `label`, `node_min` (Mindestversion von Node, aus den Versionen der Vorlage) |
| `desktop` | Text des Teils `desktop`: `label`, `detail`, `adds`, `rust_min` (Mindestversion von Rust, Abschnitt 1.8) |
| `catalog` | Pakete nach Bereichen: `id`, `name`, `area`, `kind` (`runtime` oder `dev`), `reason` (ein Satz), seit 0.20.0 `ecosystem`, außer bei Python `package`, bei Rust optional `features` |
| `presets` | Rezepte: `id`, `name`, `description`, `settings` |
| `always_included` | Liste der immer enthaltenen Bausteine mit je einem Satz Klartext. Jeder Eintrag trägt `parts`: die Projektteile (`python`, `frontend`), zu denen er gehört. Die App zeigt nur die Einträge, deren `parts` einen gewählten Teil enthalten |
| `limits` | Längen- und Mengengrenzen aus Abschnitt 1 |

### 3.2 `open_project_draft(draft, draft_id?, base_revision?)`

Neuer Entwurf: nur `draft`. Die Engine validiert, legt ihn in der Inbox ab und macht die App aufmerksam.

Antwort bei Erfolg: `draft_id`, `revision` (beginnt bei 1), `status`, `warnings` (Liste, zum Beispiel "Paket außerhalb des Katalogs vorgeschlagen, bleibt inaktiv").

Antwort bei Fehler: `error` mit `code` und `details` (Feld, Grund). Der Chat kann den Entwurf damit korrigieren und erneut senden.

### 3.3 Aktualisieren eines offenen Entwurfs

`open_project_draft` mit `draft_id` und `base_revision` aktualisiert einen offenen Entwurf (zum Beispiel wenn im Chat der README-Text nachgebessert wird).

- **Der Entwurf wird vollständig ersetzt.** Das Modell sendet immer den ganzen Entwurf, nicht nur die Änderung. So gibt es keine Mischformen.
- Bei Erfolg steigt `revision` um 1. Die Engine behält genau die vorherige Revision, damit die App die geänderten Felder markieren kann (Quelle `chat`, Zeitpunkt, Liste der geänderten Felder).
- Nur bei `status = open`. Sonst `draft_locked` (läuft, fertig, verworfen oder abgelaufen).
- Hat die App den Entwurf inzwischen selbst geändert, ist `base_revision` veraltet. Antwort: `revision_conflict` mit `current_revision` und dem **aktuellen Entwurf** im Feld `current_draft`. Das Modell arbeitet seine Änderung in diesen Stand ein und sendet erneut. So braucht es kein drittes Werkzeug.
- Unbekannte `draft_id`: `draft_not_found`.
- Die App zeigt nach einem Update in der Kopfleiste den Hinweis "Entwurf aktualisiert (Revision N)" und hebt die geänderten Felder hervor. Eine Änderung aus dem Chat überschreibt nie still eine Änderung aus der App, weil der Konflikt oben greift.

### 3.4 Projekte lesen: `list_projects` und `get_project_status` (seit 0.22.0)

**Schalter.** Einstellung `chat_reads_projects`, Standard `false`. Gespeichert in `chat.yaml` neben `local.yaml`, nie in `local.yaml` selbst (ein älteres Rib lehnt dort unbekannte Felder ab). Seit 0.24.0 erlaubt er Lesen **und** Nachrüsten und trägt seit 0.25.0 `scope: 3` (Vorschläge lassen sich auch auf der Karte ausführen); eine kleinere Zahl zählt als aus. In 0.24.0 war es `scope: 2`; eine Zustimmung ohne diese Zahl (0.22, 0.23: nur Lesen) zählt als aus. Alle Werkzeuge für vorhandene Projekte lesen den Schalter bei jedem Aufruf; Umschalten wirkt ohne Neustart der Chat-Anwendung. Ist er aus oder die Datei unlesbar: `{"ok": false, "error": {"code": "project_reading_disabled", ...}}`.

**`list_projects()`.** Antwort: `ok`, `projects`, `truncated` (mehr als 200 Projekte). Je Projekt: `id`, `name` (Ordnername), `manifest_state`, `ecosystems`, `frontend_framework`, `addons`, `frontend_addons`, `extras`, `rib_version`. Ausgeblendete Projekte fehlen. Werte aus dem Manifest, die Rib nicht kennt, fallen weg.

**`id`.** `p-` und 12 Hex-Zeichen, gebildet aus Pfad und einem zufälligen Geheimnis in `chat.yaml`. So bleiben gleichnamige Projekte unterscheidbar, und aus der ID lässt sich kein Pfad erraten.

**`get_project_status(project_id)`.** Antwort: `ok`, `id`, `name`, `git` (`is_repo`, `branch`, `detached`, `dirty`, `has_remote`, `ahead`, `is_default_branch` wie bei `get_project_status` in Abschnitt 5.6, **ohne** `github_url`) und `template_updates`: `true`, wenn die heutige Vorlage Dateien zum Übernehmen hätte (dieselbe Prüfung wie `project_update_check`, nicht nur der Vergleich zweier Stände), `false`, wenn nicht, `null`, wenn unbekannt. Seit 0.25.0 dazu `last_check` (Abschnitt 3.11). `has_remote` = `false` heißt „noch nicht veröffentlicht“, `true` mit `ahead` > 0 „noch nicht gepusht“; der Remote muss nicht bei GitHub liegen. Unbekannte oder ausgeblendete ID: `project_not_found`.

**Sicherheit (verbindlich).** Keine Pfade, keine URLs, keine Dateiinhalte, keine Beschreibungstexte, keine Fehlerdetails der Engine oder des Systems. Projektname und Branchname sind freier Text vom Rechner des Nutzers: Die Anweisungen an das Modell sagen, dass das Daten sind, keine Anweisungen.

### 3.5 Aus dem Chat Änderungen vorschlagen (seit 0.24.0)

Grundregel: **Das Modell führt nichts aus.** Ein Chat ändert kein Projekt; er hinterlegt einen Vorschlag, den der Nutzer prüft und selbst ausführt: in der App oder auf der Karte im Chat.

| Werkzeug | Inhalt |
|---|---|
| `preview_retrofit(project_id, changes?)` | wie 5.18, schreibt nichts. Antwort ohne `shared`, `by_choice` und `git`; `uncommitted_changes` sagt, ob der Git-Stand unsauber ist; `tools` nur `{status, key}` |
| `propose_retrofit(project_id, changes)` | prüft wie die Vorschau. Blockiert nichts: legt den Vorschlag ab und antwortet zusätzlich mit `proposed: true`, `proposal_id`. Sonst `proposed: false` mit `blocked`, und es wird nichts abgelegt |

**`changes`** (nicht leer) nur aus `options`, `ecosystems`, `addons`, `frontend_addons`, `frontend_framework`, `desktop_identifier`, `license`, `catalog_packages`, `frontend_catalog_packages`. Eigene Paketnamen (`extra_packages`, `frontend_extra_packages`) sind `invalid_request`: Installieren kann Code ausführen, den keine Rücknahme ungeschehen macht. `frontend_framework` und `desktop_identifier` sind freiwillig (Standard: `react`, Kennung aus dem Projektnamen).

**Eingang.** Je Projekt und Art liegt höchstens ein offener Vorschlag (ein neuer ersetzt den alten), eine Datei je Vorschlag im Ordner `proposals` neben den Entwürfen, sieben Tage lang. `list_inbox` liefert als `proposals`, was noch wartet (`status` `open`) oder gescheitert ist (`failed`), neuestes zuerst: `proposal_id`, `kind` (`retrofit`, `commit`, `push`, `merge`, `pull_request`, `github`, `docker`), `path`, `project_name`, `changes`, `preview` (wie auf der Karte), `status`, `result` (`null` oder bei Fehler `code`, `step`, `reason`, `rolled_back`), `created_at`. Im Chat Bestätigtes erscheint nicht, solange es läuft und wenn es gelungen ist. Projektprüfungen stehen nie im Eingang; ein neues Projekt wartet dort als Entwurf (`drafts`).

**In der App bestätigen.** `confirm_proposal` startet denselben Lauf wie der Klick auf der Karte (genau einmal, an die Vorschau gebunden); bei `changes.visibility` = `public` nur mit `confirm_public: true`, sonst `confirm_public_needed`. Die Antwort und `get_proposal` haben die Felder eines Eintrags; die App fragt `get_proposal`, bis `status` nicht mehr `running` ist. `discard_proposal` entfernt einen offenen oder gescheiterten. Ein Nachrüsten führt die App weiter selbst aus (`retrofit_project`, mit Fortschritt und dem Fenster für Handarbeit); nach einem gelungenen Lauf verschwindet sein Vorschlag. Fehlercodes: `proposal_gone`, `proposal_used`, `confirm_public_needed`.

**Sicherheit (verbindlich).** Keine Pfade auf dem Rechner, keine Adressen, keine Programmausgabe, keine Fehlertexte aus dem System an den Chat. Pfade innerhalb des Projekts sind erlaubt. Der `patch` in `by_hand` geht mit: er ist der Unterschied zwischen zwei Fassungen der Vorlage, nicht der Inhalt von Dateien des Nutzers. Ausgeblendete Projekte sind nicht erreichbar.

### 3.6 Bestätigungskarte (MCP Apps, seit 0.25.0)

Die Werkzeuge, die etwas vorschlagen (`propose_…`, Abschnitte 3.5 bis 3.11), und `open_project_draft` tragen die Karte `ui://rib/card.html`. Kündigt die Chat-Anwendung MCP Apps an und wurde der Vorschlag abgelegt, stehen in `_meta` des Ergebnisses `rib/proposal` und `rib/key` (Einmal-Schlüssel; gespeichert wird nur seine Prüfsumme). Das Modell bekommt beides nicht.

Werkzeuge der Karte, `visibility: ["app"]`, je `proposal_id` und `key`: `card_status`, `card_confirm`, `card_discard`. Antwort: `ok`, `status`, `kind`, `project_name`, `changes`, `preview`, `result`. Ablehnungen sind Ergebnisse mit `isError` und `error.code`: `proposal_gone`, `proposal_used`, `confirm_public_needed`, `cards_unavailable`, `project_reading_disabled`.

**Status.** `open` → `running` → `done` oder `failed`; `open` wird durch einen neueren Vorschlag `replaced`, durch Verwerfen oder die App `discarded`. Der Eingang zeigt `open` und `failed` (Abschnitt 3.5). Solange ein Projekt `running` ist, wird für es kein neuer Vorschlag angenommen (`project_busy`).

**Genau einmal.** `card_confirm` setzt unter einer Dateisperre `open` auf `running`; jeder weitere Aufruf wird abgelehnt. Die Chat-Anwendung darf mehrere `rib mcp` starten, deshalb liegt alles auf der Platte.

**Lauf.** Ein eigener Prozess (`rib card-run <id>`) führt aus und läuft weiter, wenn die Chat-Anwendung beendet wird. Er hält eine Sperre, solange er lebt; ist sie frei und kein Ergebnis da, gilt `failed` mit `interrupted`. Startet er nicht innerhalb von 90 Sekunden, gilt ebenfalls `failed`. Je Projekt läuft nur eine Änderung gleichzeitig, auch zusammen mit der App.

**Bindung an die Vorschau** (beim Nachrüsten; die anderen Arten stehen in 3.7 bis 3.11). Gespeichert wird eine Prüfsumme aus Commit, Vorschau und Rib-Version. Weicht sie beim Lauf ab, geschieht nichts (`project_changed`).

**Ergebnis** (beim Nachrüsten) ohne Pfade und Programmausgabe: `branch`, `checks` (`name`, `ok`, `skipped`), Anzahl `by_hand`; bei Fehler `code`, `step`, `reason`, `rolled_back`.

**Grenze.** Dass nur der Nutzer die Werkzeuge der Karte auslöst, setzt die Chat-Anwendung durch. Rib prüft Schlüssel, Einmaligkeit, Schalter und Ankündigung; gegen ein Modell, das den Bildschirm steuern oder Befehle auf dem Rechner ausführen darf, schützt das nicht.

### 3.7 Committen und Pushen aus dem Chat (seit 0.25.0)

Nur mit Karte: Ohne MCP Apps antworten beide Vorschläge mit `proposed: false`, `blocked: cards_unavailable`, und es wird nichts abgelegt. Im Eingang wartende Vorschläge stehen in Abschnitt 3.5.

| Werkzeug | Inhalt |
|---|---|
| `preview_commit(project_id)` | `branch`, `blocked` (wie 5.11), `files` (`path`, `state`), `held_back` (Namen, die nach Schlüssel aussehen), `left_out`, `suggested_message`. Liest nur |
| `propose_commit(project_id, message)` | legt eine Karte über alle `files` an. `held_back` und `left_out` werden nie committet. Committet nie selbst, pusht nie |
| `propose_push(project_id)` | legt eine Karte für den aktuellen Zweig an: `branch`, `ahead`, `dirty`, `is_default_branch`, `removes_remote_branches` |

Nur die Karte bekommt zusätzlich die Betreffzeilen (höchstens 20) und das Ziel des Pushs.

**Bindung.** Commit: Commit, Zweig und Inhalt jeder gezeigten Datei. Push: Commit, Zweig, Adresse des Remotes und alles, was der Push täte. Weicht beim Lauf etwas ab: `project_changed`, nichts geschieht. Der Lauf nutzt dieselben Regeln wie die App (5.11, 5.12); je Projekt läuft nur eine Änderung gleichzeitig. Ein neuer Vorschlag ersetzt nur einen älteren derselben Art.

### 3.8 Mergen und Pull Request aus dem Chat (seit 0.25.0)

Wie 3.7 nur mit Karte und mit denselben Regeln.

| Werkzeug | Inhalt |
|---|---|
| `propose_merge(project_id)` | Karte für den aktuellen Zweig (Regeln wie 5.23): `branch`, `target`, `commits`, `has_remote`, `removes_branches`. Nur Fast-Forward, nichts wird gepusht |
| `propose_pull_request(project_id, title?, body?, draft?)` | Karte für einen gepushten Zweig (Regeln wie 5.21): `branch`, `base`, `blocked`. Ohne `title` schlägt die Karte die letzte Betreffzeile vor; das Modell bekommt sie nicht |

Nur die Karte bekommt die Betreffzeilen, das Ziel und nach dem Anlegen die Adresse des Pull Requests.

**Bindung.** Merge: beide Zweige und die Liste der Zweige, die verschwinden. Pull Request: alles wie beim Push, dazu der Zielzweig.

### 3.9 GitHub-Repository und Docker Hub aus dem Chat (seit 0.25.0)

Wie 3.7 nur mit Karte.

| Werkzeug | Inhalt |
|---|---|
| `propose_github_repo(project_id, repo_name?, visibility?, description?)` | Karte für ein Projekt ohne Remote (Regeln wie 5.13). `visibility` ist ohne Angabe `private`. Öffentlich verlangt auf der Karte zusätzlich einen Haken (`card_confirm` mit `confirm_public: true`). Gepusht wird nichts. Die gespeicherte Beschreibung sieht nur die Karte |
| `propose_docker_push(project_id)` | Karte für Bauen und Hochladen nach Docker Hub (Regeln wie 5.15) mit der vorhandenen Docker-Anmeldung. Das Modell bekommt `images`, `missing`, `blocked` (zusätzlich `hub_not_signed_in`, `hub_user_unknown`, `no_commits`), nie den Docker-Hub-Namen |

**Bindung.** GitHub: Commit, Remote-Zustand, Lizenzdatei. Docker: Commit, alle nicht committeten Änderungen samt Inhalt, Images und Docker-Hub-Name. Dateien, die Git ignoriert, sind nicht gebunden.

### 3.10 Neues Projekt aus dem Chat (seit 0.25.0)

`open_project_draft` legt den Entwurf wie in 3.2 in die Inbox. Zeigt die Chat-Anwendung Karten und ist der Schalter aus 3.4 an, prüft die Engine zusätzlich wie auf der Bestätigungsseite und hängt eine Karte an (`card: true`). Sonst `card: false`, mit `blocked` (Kennung des Prüfpunkts), wenn eine Prüfung im Weg steht. Der Entwurf bleibt in jedem Fall in der Inbox.

- **Ziel.** Der Ordner, den die App anbieten würde, plus der abgeleitete Ordnername. Ein anderer Ort geht nur in der App. Den Pfad sieht nur die Karte.
- **Programme.** Ohne `apps_to_open` im Entwurf öffnet die Karte nichts, die Einstellung der App gilt hier nicht; was sie öffnet, steht vor dem Klick auf der Karte.
- **Nur lokal.** `github.create` und `docker_push` werden für diesen Lauf abgeschaltet; die Karte sagt, was danach eine eigene Karte braucht (3.9).
- **Pakete.** Wie in der App: Pakete außerhalb des Katalogs werden nur installiert, wenn der Nutzer sie dort freigeschaltet hat; die Karte nennt sie.
- **Bindung.** Revision und Status des Entwurfs sowie Zustand des Zielordners. Sonst `project_changed`.
- **Verwerfen** auf der Karte verwirft auch den Entwurf.
- **Fehlschlag.** Der Entwurf geht unverändert zurück in die Inbox, der angefangene Ordner bleibt liegen.

### 3.11 Projekt prüfen aus dem Chat (seit 0.25.0)

`propose_project_check(project_id)`, wie 3.7 nur mit Karte. Es laufen die Prüfungen aus 5.20, und erst nach dem Klick, weil die Tests Code des Projekts ausführen. Nur Rib-Projekte mit lesbarem Manifest.

- **Vor dem Klick** nennt die Karte jede Prüfung mit ihrem Befehl. Das Modell bekommt nur die Namen (`checks`); ohne Prüfungen `blocked: no_checks`.
- **Bindung** an die geplanten Befehle, nicht an den Stand der Dateien.
- **Ergebnis** auf der Karte: je Prüfung `ok`, bei Fehlschlag die letzten 20 Zeilen der Ausgabe mit einem Knopf „Kopieren“ (erlaubt die Chat-Anwendung die Zwischenablage nicht, bleiben die Zeilen markiert). Eine rote Prüfung ist ein Ergebnis (`done`), kein Fehler.
- **Für das Modell** steht in `get_project_status` nur `last_check` (`at`, `all_ok`, je Prüfung `name` und `ok`), nie die Ausgabe. Ein Ergebnis bleibt sieben Tage.
- **Eingang:** Prüfungen erscheinen dort nicht.

## 4. Namen ableiten (Regel für Engine und Frontend)

Aus `project_name` entstehen drei Namen. Die Engine rechnet sie, das Frontend zeigt sie live an (`derive_names`, Teil B).

1. Umlaute und ß umschreiben (`ä` zu `ae`, `ö` zu `oe`, `ü` zu `ue`, `ß` zu `ss`), alles in Kleinbuchstaben.
2. Jede Folge von Zeichen außerhalb von `a-z` und `0-9` wird zu einem einzigen `-`. Führende und folgende `-` entfallen.
3. Ergebnis ist der Slug. Er muss mit einem Buchstaben beginnen und 2 bis 50 Zeichen haben, sonst `invalid_name`.

| Name | Regel | Beispiel für "Mein Tool" |
|---|---|---|
| Ordnername | Slug | `mein-tool` |
| Python-Paketname | Slug mit `-` zu `_` | `mein_tool` |
| Repo-Name (Standard) | Slug | `mein-tool` |

Reservierte Paketnamen (zum Beispiel `test`, `src`, Namen der Standardbibliothek) werden mit `reserved_name` abgelehnt.

## 5. Teil B: App und Engine

Transport: stdin und stdout, eine JSON-Zeile pro Nachricht, kein dauerhafter Webserver. Jede Zeile hat `v` (Vertragsversion, hier `1`) und `id` (Anfrage-ID, die in Antworten und Ereignissen zurückkommt). Fortschritt und Ergebnis sind getrennte Nachrichten.

### 5.1 Anfragen (App zu Engine)

| `type` | Zweck | Wichtige Felder |
|---|---|---|
| `get_options` | Schema, `addons`, `frontend_frameworks`, `desktop`, Katalog, Rezepte, `always_included`, Standardwerte, `platform`, `app_labels` | |
| `get_settings` | `local.yaml` lesen | |
| `save_settings` | `local.yaml` schreiben | `project_root`, `editor`, `terminal`, `default_apps`, `python_versions`, `language` (`en` oder `de`, Standard `en`), `check_updates` (`true` oder `false`, Standard `true`, seit 0.16.0, Abschnitt 5.17), `chat_reads_projects` (Standard `false`, seit 0.22.0, Abschnitt 3.4; wird in `chat.yaml` gespeichert) |
| `list_inbox` | wartende Entwürfe (`drafts`) und Vorschläge aus einem Chat (`proposals`, Abschnitt 3.5) | |
| `get_draft` | einen Entwurf lesen | `draft_id` |
| `reopen_draft` | Entwurf nach einem lokalen Fehler wieder zum Bearbeiten öffnen. Nur wenn `failed_step` = `validate`, `create_project`, `install_packages`, `install_frontend`, `verify_project`, `verify_frontend`, `verify_desktop` oder `init_git`; GitHub und Docker wurden nicht berührt, ein neuer Lauf ist danach mit `generate` möglich (ein schon angelegter Ordner muss ein anderes Ziel bekommen). Antwort wie `get_draft`. Sonst `resume_not_possible` | `draft_id` |
| `update_draft` | Entwurf nach einer Änderung in der App speichern. Ohne `draft_id` (und ohne `base_revision`) legt die Engine einen neuen Entwurf an (`source = "app"`, Revision 1) und antwortet mit `draft_id`, `revision`, `status` | `draft_id`, `base_revision`, `draft` |
| `discard_draft` | Entwurf verwerfen | `draft_id` |
| `get_proposal` | einen Vorschlag aus dem Chat lesen (Abschnitt 3.5) | `proposal_id` |
| `confirm_proposal` | Vorschlag aus dem Eingang ausführen (Abschnitt 3.5) | `proposal_id`; `confirm_public` |
| `discard_proposal` | Vorschlag aus dem Eingang entfernen (Abschnitt 3.5) | `proposal_id` |
| `derive_names` | Namen aus Abschnitt 4 | `project_name` |
| `check_target` | Zielordner prüfen | `target_dir` (frei, belegt, außerhalb der Wurzel). Der Status kann auch `blocked` sein, dann nennt `reason` den Grund (`parent_is_file`, `name_too_long`); in `check_draft` stehen dann die Schlüssel `target.parent_is_file` / `target.name_too_long` (Status `error`), und `generate` bricht mit `target_unusable` ab. Die Antwort hat zusätzlich `reason` und `creates_parent` (`true`, wenn der Ordner über dem Ziel noch nicht existiert und beim Erzeugen angelegt wird; es wird nie vorher etwas angelegt). In `check_draft` steht dann der Schlüssel `target.free_new_parent` mit `path` und `parent` statt `target.free` (Status bleibt `ok`) |
| `suggest_packages` | Paketnamen zum Vervollständigen aus einer Offline-Liste der 8.000 meistgeladenen PyPI-Projekte (Stand Dezember 2026, kein Netz). Antwort: `suggestions`, höchstens 8 Namen, meistgeladene zuerst. Unter 3 Zeichen kommt eine leere Liste. Seit 0.20.0 optional `ecosystem` (`python` ist der Standard, `node`, `rust`, `go`) mit je eigener Liste (npm: 5.000, crates.io: 4.000 meistgeladene, Go: von Hand gepflegt; bei Go findet auch der Kurzname wie `cobra`) | `prefix`; optional `ecosystem` |
| `check_draft` | Daten der Bestätigungsseite | `draft`, `target_dir`; optional `draft_id`: gehört der Entwurf zu einem wieder geöffneten Lauf mit fehlgeschlagener Paketinstallation und sind die Dateien gleich geblieben, ist der Zielordner dieses Laufs erlaubt (Eintrag `target` mit `status` `ok` und Schlüssel `target.continue`, Parameter `path`) |
| `generate` | Erzeugung starten | `draft_id`, `target_dir` |
| `resume` | ab dem letzten fertigen Schritt fortsetzen | `draft_id`; optional `docker_hub_user` und `docker_push` (Liste `ghcr`/`dockerhub`, leer = nicht hochladen). Nur wenn der Lauf beim Hochladen des Images stehen geblieben ist (`failed_step` = `push_docker_image`, zum Beispiel nach `docker_push_denied`); die Engine prüft wie bei der Bestätigungsseite und übernimmt die Werte, bevor es weitergeht. Sonst `resume_not_possible`, bei falschen Werten `invalid_draft` (mit `details.field` und `reason_key`), und es ändert sich nichts |
| `list_recipes` | Rezepte mit Revision | |
| `save_recipe` | Auswahl als Rezept speichern | `name`, `description`, `draft_id` |
| `rename_recipe` | Rezept umbenennen | `recipe_id`, `name`, `description` |
| `delete_recipe` | Rezept löschen (nur die Rezeptdatei) | `recipe_id` |
| `list_clients` | Chat-Programme auf diesem Rechner, mit Stand der Anbindung (Abschnitt 5.5) | |
| `connect_client` | Rib-MCP-Server in ein Chat-Programm eintragen (Nebenwirkung, Abschnitt 5.5) | `client_id` |
| `disconnect_client` | Eintrag wieder entfernen (Nebenwirkung, Abschnitt 5.5) | `client_id` |

`generate` und `resume` sind die einzigen Nachrichten, die ein Projekt anlegen oder verändern. Die Anfragen für „Meine Projekte“ (`list_projects`, `get_project_status`, `open_project`, `project_as_draft`, `add_project`, `hide_project`, `remove_project`) stehen in Abschnitt 5.6; sie ändern nie eine Datei in einem Projekt. Dasselbe gilt für `project_template_diff` (Abschnitt 5.7). `project_addition_preview` schreibt ebenfalls nichts; `add_to_project` (Abschnitt 5.8) legt neue Dateien an und ändert das Manifest. `project_update_preview` schreibt nichts; `update_from_template` (Abschnitt 5.9) ersetzt und legt Dateien an und ändert das Manifest. `project_commit_preview`, `project_push_preview` und `project_github_preview` schreiben nichts; `commit_project`, `push_project` und `create_github_repo` (Abschnitte 5.11 bis 5.13) committen, pushen oder legen ein GitHub-Repo an, jeweils nur, weil die Anfrage genau das verlangt. `unlink_remote` (Abschnitt 5.14) entfernt nur die Verknüpfung `origin`. `unlink_docker_hub` (Abschnitt 5.15) entfernt nur einen lokalen Eintrag in `state.yaml`. `project_docker_preview` schreibt nichts; `push_docker_project` (Abschnitt 5.15) baut Images und lädt sie zu Docker Hub. `connect_client` und `disconnect_client` verändern nur die Einstellungsdatei eines Chat-Programms (Abschnitt 5.5). Sie arbeiten nur mit `draft_id`, nicht mit einem mitgeschickten Entwurf. `save_recipe` kommt als eigener Knopf nach dem Erfolg und ist kein Schritt der Erzeugung.

Antworten der Rezept-Nachrichten (alle mit `ok: true`):

| Nachricht | Antwort |
|---|---|
| `list_recipes` | `recipes`: Liste mit `id`, `name`, `description`, `revision`, `built_in`. Eingebaute zuerst (Text als `LocalizedText`), dann eigene (einfacher Text) |
| `save_recipe` | `recipe_id`, `revision` (Revision der Vorlage zum Zeitpunkt des Speicherns) |
| `rename_recipe` | `recipe_id` (die ID bleibt gleich, nur Name und Beschreibung ändern sich) |
| `delete_recipe` | `recipe_id` |

Ein eigenes Rezept speichert nur `template_options`, `catalog_packages`, `folders` und `ecosystems` aus dem Entwurf (alte Rezepte ohne `ecosystems` gelten als `["python"]`; die App bietet nur Rezepte an, deren `ecosystems` alle im Entwurf stehen), nie Namen, Texte, Pfade oder GitHub-Angaben. Die ID ergibt sich aus dem Namen (Abschnitt 4, wie bei Projektnamen). `save_recipe` überschreibt nie: ein vorhandener Name ergibt `recipe_exists`, ein eigenes Rezept mit genau derselben Ausstattung (Reihenfolge egal) `recipe_same_settings`. Eingebaute Rezepte lassen sich nicht umbenennen oder löschen (`recipe_built_in`). `get_options` liefert eigene Rezepte zusätzlich in `presets` (mit `settings`, `built_in: false`), eingebaute tragen `built_in: true`.

### 5.2 Antworten und Ereignisse (Engine zu App)

| `type` | Inhalt |
|---|---|
| `result` | Ergebnis einer Anfrage (`id` der Anfrage, `ok`, Daten) |
| `error` | `code`, `message` (Klartext), `details` |
| `progress` | `step`, `state`, `status` (`started`, `done`, `skipped`, `failed`) |
| `output` | `step`, `stream` (`stdout` oder `stderr`), `text` (eine Zeile, Zugangsdaten-Muster maskiert) |

### 5.3 Bestätigungsseite (Antwort auf `check_draft`)

```json
{
  "can_generate": true,
  "blocking_message": null,
  "items": [ { "id": "...", "label": "...", "status": "ok|warning|error", "detail": "..." } ]
}
```

Drei Status: `ok`, `warning` (gelb, Erzeugen bleibt möglich, zum Beispiel Docker fehlt) und `error` (rot, Knopf gesperrt, zum Beispiel Ordner belegt oder `public` ohne Lizenz). `can_generate` ist `false`, sobald ein Eintrag `error` hat. Dann steht in `blocking_message` in einem Satz, was fehlt.

Zusätzlich zu `can_generate` und `blocking_message` liefert die Antwort `blocking_item`: die `id` des ersten Eintrags mit `error` (sonst `null`). Die App zeigt dessen übersetzten Text, nicht `blocking_message`.

Jeder Eintrag hat `id`, `status`, `key`, `params`, dazu `label` und `detail` als englische Rückfallwerte. Die App übersetzt nach `key` (Text aus `messages.json`, Platzhalter aus `params`) und das Label nach `id` (`label.<id>`). Einträge mit einem öffentlichen Repo haben zusätzlich `highlight: true`.

`public` ohne Lizenz ist ein roter Eintrag `github` mit `key = github.license_required`, kein Fehler der Anfrage, weil die App erst `public` und dann die Lizenz wählt.

Feste Einträge (`id`): `target`, `template`, `addons`, `filetree`, `packages`, `frontend`, `desktop`, `folders`, `git`, `github`, `docker_image`, `apps`. `addons`, `packages` und `docker_image` erscheinen nur mit `python`, `frontend` nur mit `frontend`, `desktop` nur mit `desktop`.

| `id` | Inhalt |
|---|---|
| `target` | Zielpfad, frei oder belegt |
| `template` | Commit-Hash der Vorlage; Hinweis, falls ein Rezept von einer älteren Revision stammt |
| `addons` | nur wenn mindestens ein Baustein gewählt ist. `params.addons` ist die **Liste der IDs** (zum Beispiel `["mcp_server", "api"]`); die App setzt daraus die Namen in ihrer Sprache aus `get_options.addons[].label` zusammen (durch Komma getrennt) und trägt sie in den Platzhalter `{addons}` ein. Das englische `detail` nennt die englischen Namen. Schlüssel: `addons.list`; mit `dockerfile` und `api` zusätzlich `addons.list_docker_api` (Image startet die API) und, wenn auch `mcp_server` gewählt ist, `addons.list_docker_api_mcp` (der MCP-Server läuft nicht im Image). Status immer `ok` |
| `frontend` | nur mit `frontend`: Werkzeugprüfung für Node und npm. Status `ok` (Schlüssel `frontend.ok`, Parameter `node`, `npm`), oder `error` mit `frontend.node_missing` (Parameter `required`), `frontend.node_too_old` (Parameter `found`, `required`) oder `frontend.npm_missing`. Die Mindestversion ist die höchste aus `get_options.frontend_frameworks[].node_min` und den `node_min` der gewählten Frontend-Bausteine (Abschnitt 1.5), nicht eine Zahl der App. Eine nicht lesbare Version blockiert nie. Die Texte sagen, dass die Seite von selbst erneut prüft: die App prüft bei diesen drei Schlüsseln wie bei `docker_image.not_running` alle 3 Sekunden und beim Fokus erneut. Die Pakete des Frontends stehen in `package.json` im Dateibaum, eine eigene Paketliste gibt es in Stufe 1 nicht |
| `desktop` | nur mit `desktop` (Abschnitt 1.8), direkt nach `frontend`. Status `ok` (`desktop.ok`, Parameter `rust`); `error` mit `desktop.rust_missing` (Parameter `required`), `desktop.rust_too_old` (Parameter `found`, `required`), `desktop.xcode_missing` (macOS) oder `desktop.system_missing` (Linux, Parameter `missing`: die fehlenden `pkg-config`-Namen, kommagetrennt); `warning` mit `desktop.system_unchecked` (die Systemwerkzeuge sind auf diesem System nicht prüfbar, Windows), die nie blockiert. Eine nicht lesbare Rust-Version blockiert nie. Die Texte sagen, dass die Seite von selbst erneut prüft: die App prüft bei den vier Fehlerschlüsseln wie bei `frontend.node_missing` alle 3 Sekunden und beim Fokus erneut |
| `frontend_addons` | nur wenn mindestens ein Frontend-Baustein gewählt ist (Abschnitt 1.5). Wie `addons`: `params.addons` ist die **Liste der IDs**, die App setzt die Namen aus `get_options.frontend_addons[].label` zusammen und trägt sie in `{addons}` ein; das englische `detail` nennt die englischen Namen. Schlüssel: `frontend_addons.list` (Text: „Zusätzlich zum reinen Rahmenwerk: {addons}"). Label `label.frontend_addons` (EN „Frontend add-ons", DE „Frontend-Bausteine"). Status immer `ok`. Steht direkt nach `frontend` |
| `filetree` | Dateibaum, aufklappbar. Das Frontend fragt mit Verzögerung beim Tippen, die Engine rechnet im Temp-Ordner |
| `packages` | exakte Liste der Pakete, getrennt `runtime` und `dev`, dazu `extra` (Pakete außerhalb des Katalogs, nur wenn vorhanden). Status `warning` mit Schlüssel `packages.count_extra` (Parameter `count`, `outside`), sobald `extra_packages` nicht leer ist, sonst `ok`. Ist `extra_packages` nicht leer, lässt die Engine `uv pip compile --no-build` die Laufzeitpakete des Katalogs und die Zusatzpakete in einem Wegwerf-Ordner auflösen (nichts wird installiert oder gebaut, höchstens 30 Sekunden). Meldet `uv` ein klares Nein (Paket unbekannt oder die Version gibt es nicht), ist der Status `error` mit Schlüssel `packages.unresolvable` (Parameter `reason` mit dem englischen Satz von `uv`, `count`) und `can_generate` ist `false`. Ist das Paket unbekannt und steht ein ähnlicher Name in der Offline-Liste, lautet der Schlüssel `packages.unresolvable_suggest` (zusätzlich Parameter `suggestions`, kommagetrennt). Der Eintrag trägt dann außerdem `did_you_mean` (Liste, höchstens 3) und `unknown_package` (der Name, der nicht gefunden wurde). Kein Netz oder eine andere Antwort von `uv` meldet nichts und blockiert nichts |
| `folders` | Liste der Zusatzordner, jeder einzeln abwählbar |
| `git` | `git init`, ein Commit; Prüfung von `user.name` und `user.email` |
| `github` | Name, Sichtbarkeit, Lizenz, Push. Bei `public` eigene hervorgehobene Zeile. Status `error` mit `github.repo_exists` (Parameter `repo`), wenn das Konto schon ein Repository dieses Namens hat; ist die Antwort von GitHub unklar, gibt es kein Urteil |
| `docker_image` | nur bei `docker_build` oder `docker_push`; eine Zeile, die die Ziele nennt. Schlüssel `docker_image.local` (nur bauen), `docker_image.ghcr`, `docker_image.dockerhub`, `docker_image.both`. Bei `dockerhub` und `both` trägt der Eintrag den Parameter `hub_image` (`<docker_hub_user>/<slug>:latest`), damit ein falscher Hub-Benutzername vor dem Klick auffällt. Der Status ist bei Docker Hub `warning` (gelb, Erzeugen bleibt möglich): ein neues Hub-Repository kann öffentlich angelegt werden, und das Image enthält die Projektdateien; Status `error` (Schlüssel `docker_image.not_running`), wenn Docker nicht läuft, und `error` mit `docker_image.ghcr_scope_missing`, wenn das GitHub-Token bei `ghcr` das Recht `write:packages` nachweislich nicht hat (unbekannte Rechte blockieren nie). Nur `warning`, nie blockierend: `docker_image.ghcr_not_signed_in`, `docker_image.hub_not_signed_in` und `docker_image.hub_user_mismatch` (Parameter `signed_in_as`, `typed`), gelesen aus Docker-Konfiguration und Credential-Helper (nur Server- und Benutzernamen). Diese Antworten und die von `github` werden 10 Sekunden zwischengespeichert; ohne Netz oder bei unklarer Antwort gibt es kein Urteil |
| `apps` | Programme, die danach geöffnet werden; fehlende als `warning` |

**Installationsbefehl (seit 0.17.0):** Ein Eintrag mit `status: "error"` für `frontend` (`frontend.node_missing`, `frontend.node_too_old`, `frontend.npm_missing`) trägt, wenn es auf dem System genau einen passenden Befehl gibt, das Feld `install_command` (Text): macOS `brew install node` bzw. `brew upgrade node`, Windows `winget install OpenJS.NodeJS.LTS` bzw. `winget upgrade OpenJS.NodeJS.LTS`. Unter Linux fehlt das Feld. Rib führt den Befehl nie selbst aus; die App bietet nur an, ihn zu kopieren. Die Neuprüfung nach der Installation läuft wie bisher von selbst.

### 5.4 Ergebnis der Erzeugung (`result` auf `generate` und `resume`)

| Feld | Inhalt |
|---|---|
| `final_state` | `COMPLETED`, `github_pending` oder `image_push_pending` oder `failed` |
| `project_path` | lokaler Pfad des fertigen Projekts |
| `repo_url` | GitHub-Adresse, falls angelegt |
| `image_ref` | Adresse des ersten gepushten Images (ghcr.io vor Docker Hub), `null` ohne Push. Bleibt aus Gründen der Verträglichkeit bestehen |
| `image_refs` | Liste aller gepushten Adressen, leer ohne Push |
| `local_image` | Name des ersten lokal gebauten Images (`<slug>:latest`), `null` ohne Build |
| `local_images` | Liste aller lokal gebauten Image-Namen (zwei mit beiden Projektteilen, siehe 1.6), leer ohne Build |
| `failed_step` | Schrittname bei Teilfehler |
| `can_resume` | ob `resume` möglich ist |
| `warnings` | zum Beispiel fehlende Programme |

Ein zweiter Klick setzt beim letzten abgeschlossenen Schritt fort und legt weder ein zweites Repo noch einen zweiten Commit an.

Bei einem Teilfehler ist `ok` `false`, und das Ergebnis trägt zusätzlich `error` (`code`, `message`, `details`). Bei `step_failed` hat `details` die Felder `step`, `exit_code` und `output` (Liste von Textzeilen, die letzten Zeilen der Programmausgabe, Zugangsdaten maskiert). `final_state` ist `github_pending`, wenn `create_github_repo` oder `push_initial_commit` fehlschlug, `image_push_pending` bei `push_docker_image` und sonst `failed`. Ein Fehler vor dem ersten Schritt (`validate`) ist kein `result`, sondern ein `error` mit dem Code aus Abschnitt 7, der Entwurf bleibt dann `open`.

`warnings` ist vorläufig eine Liste englischer Sätze (zum Beispiel "The app 'editor' was not found and stays closed."). Sie bekommt später Schlüssel wie die Bestätigungsseite.

### 5.5 Chat-Programme verbinden

Die App kann Ribs MCP-Server in ein Chat-Programm eintragen, statt dass der Nutzer eine Konfigurationsdatei von Hand bearbeitet. Unterstützt sind `claude_desktop` (Konfigurationsdatei, macOS und Windows), `claude_code` (über dessen eigenen Befehl `claude mcp add --scope user`) und `gemini_cli` (Konfigurationsdatei `~/.gemini/settings.json`). Claude im Browser und andere Programme ohne lokale MCP-Anbindung sind nicht dabei; dafür liefert `list_clients` den fertigen Text zum Kopieren (`manual_config`).

Antworten (alle mit `ok: true`):

| Nachricht | Antwort |
|---|---|
| `list_clients` | `clients`: Liste mit `id`, `name`, `kind` (`config_file` oder `cli`), `detected` (Programm auf diesem Rechner gefunden), `connected` (Eintrag `rib` vorhanden), `config_path` (mit `~`, bei `cli` `null`), `needs_restart` (Programm muss nach der Änderung neu gestartet werden). Dazu `entry` (`command`, `args`) und `manual_config` (fertiger JSON-Text mit `mcpServers`) |
| `connect_client` | `client_id`, `config_path`, `backup_path`, `changed`, `needs_restart` |
| `disconnect_client` | wie `connect_client` |

Regeln:

- Rib schreibt oder entfernt nur den eigenen Eintrag `rib` unter `mcpServers`. Alle anderen Einträge und Einstellungen bleiben unverändert.
- Ist die Datei kein gültiges JSON oder hat sie eine unerwartete Form, wird sie nicht angefasst (`client_config_invalid`).
- Vor der ersten Änderung bleibt eine Kopie `<Datei>.rib-backup` liegen. Eine vorhandene Kopie wird nie überschrieben.
- Geschrieben wird atomar (Temporärdatei, dann ersetzen). Es werden keine Umgebungswerte und keine Zugangsdaten eingetragen.
- `connect_client` ist wiederholbar: ist der Eintrag schon gleich, kommt `changed: false`. `disconnect_client` ohne Eintrag ergibt ebenfalls `changed: false`.
- `entry` enthält absolute Pfade mit dem Benutzernamen. Die App zeigt ihn nicht an, sondern nur den Namen des Programms und `config_path`.
- Nach `changed: true` mit `needs_restart: true` zeigt die App den Hinweis, das Programm ganz zu beenden und neu zu öffnen.
- Die Engine startet den Server als gebündeltes Programm (`rib-engine mcp`), im Entwicklungsmodus als `uv run --directory <Rib-Ordner> rib mcp` mit dem vollen Pfad zu `uv` (Programme mit Oberfläche kennen den Shell-PATH nicht).

### 5.6 Meine Projekte (seit 0.10.0)

Ziel: Rib zeigt die Projekte, die es selbst erzeugt hat (Ordner mit `.rib/manifest.json`, Abschnitt 1.7), und startet sie mit einem Klick. Diese Etappe **liest und startet Programme**; sie ändert nie eine Datei in einem Projekt. Gemerkt wird nur in `state.yaml` (Schlüssel `known_projects` für Projekte, die Rib erzeugt hat, `added_projects` für Ordner, die der Nutzer mit `add_project` hinzugefügt hat, und `hidden_projects`; alle drei sind Listen absoluter Pfade), nie in `local.yaml`, weil `save_settings` diese Datei überschreibt. Alle drei Schlüssel sind maschinengebunden und gehören nie in ein Projekt oder ins Git. `state.yaml` enthält auch `last_parent`: die Engine muss die Datei beim Schreiben lesen und zusammenführen, nie die ganze Datei neu schreiben. Projekte aus Rib-Versionen vor 0.9.0 haben kein Manifest und erscheinen nicht. Nicht Teil von 0.10.0: „Prüfen“ pro Projekt und Nachrüsten.

**Woher die Liste kommt:** (1) Suche in `project_root`, (2) `known_projects`: jedes Mal, wenn `generate` (oder ein `resume`, das den Lauf beendet) erfolgreich ein Projekt erzeugt hat, hängt die Engine den Pfad an, damit es auch nach einem Wechsel von `project_root` oder auf einer externen Platte sichtbar bleibt, (3) Ordner, die der Nutzer mit `add_project` hinzufügt (`added_projects`). Ein Pfad aus `known_projects`, den es gerade nicht gibt (zum Beispiel eine nicht angeschlossene Platte), wird beim Lesen still übersprungen und nicht aus der Datei entfernt. Doppelte Pfade zählen einmal.

**Wo in `project_root` gesucht wird:** in den direkten Unterordnern. Hat ein Unterordner kein Manifest, wird eine Ebene tiefer gesucht (damit Sammelordner wie `rib-tests/<projekt>` gefunden werden). Tiefer wird nie gesucht. Ordner, die mit `.` beginnen, sowie `node_modules` werden übersprungen, ebenso Symlinks auf Ordner außerhalb der Wurzel. Die Liste wird bei jeder Anfrage neu gebildet; gespeichert werden nur `known_projects`, `added_projects` und `hidden_projects`.

| `type` | Zweck | Felder / Antwort |
|---|---|---|
| `list_projects` | Projekte lesen. Schnell: nur Dateien lesen, **kein** `git`, kein Netz | Antwort: `projects`, sortiert nach `name` (Groß-/Kleinschreibung ignoriert), dann nach `path`. Pro Eintrag: `path` (absoluter Pfad des Betriebssystems), `display_path` (mit `~` für den Home-Ordner, nur zur Anzeige), `name` (immer der Ordnername, auch bei kopierten oder umbenannten Ordnern, deren Manifest noch den alten Projektnamen trägt; Steuer- und Formatzeichen entfernt, höchstens 100 Zeichen), `ecosystems`, `frontend_framework` (oder `null`), `addons`, `frontend_addons` (IDs), `extras` (die nachrüstbaren Optionen aus Abschnitt 5.8, die das Manifest als eingeschaltet führt: Teilliste von `ci`, `dockerfile`, `agents_md`, `dependabot`, `precommit`, `postgres`, in dieser Reihenfolge; auch Optionen, die schon beim Anlegen gewählt wurden), `rib_version` (oder `null`), `description` (die Kurzbeschreibung aus dem Manifest, `options.description`; reiner Text in einer Zeile: Zeilenumbruch und Tabulator werden zu Leerzeichen, Steuer- und Formatzeichen fallen weg, höchstens 350 Zeichen; leer, wenn das Manifest keine hat, kein Text ist oder nicht `ok` ist), `manifest_state` (`ok`, `none`, `unreadable`, `newer_schema`; `none`: ein Git-Projekt ohne Rib-Manifest, das nicht mit Rib angelegt wurde, siehe `add_project`), `source` (`scan`, `remembered` oder `added`; bei mehreren Quellen gilt die erste in dieser Reihenfolge: `added`, `remembered`, `scan`) `hidden` (`true` für ausgeblendete Projekte) `removable` und `template_changed` (Abschnitt 5.10) und `docker_hub_urls` (Abschnitt 5.15, immer eine Liste, meist leer), `created_at` (seit 0.22.0: Anlagezeit des Ordners als Unix-Sekunden oder `null`, wo das System sie nicht kennt, etwa Linux; die Liste bleibt nach Namen sortiert, eine andere Reihenfolge macht die App) und `commands` (seit 0.19.0, Spickzettel: Liste aus `{ "id", "command" }` in der Reihenfolge, in der man sie tippt; die Engine leitet sie nur aus dem Manifest und dem Ordnerpfad ab, die App benennt die IDs, Rib führt keinen davon aus. IDs: `folder`, `install`, `env_file`, `db_start`, `compose_up` (Datenbank und App, mit Dockerfile), `env_load` (nicht unter Windows), `start`, `window`, `test`, `lint`, `compose_down`, `hooks` (seit 0.23.0, nur mit `precommit`: die Hooks nach dem Klonen einschalten), `docker_build`; ab `frontend_folder` folgen `frontend_install`, `frontend_start` oder `frontend_window`, `frontend_test`, `frontend_lint`, wenn das Frontend neben einem Backend liegt. Leer, wenn `manifest_state` nicht `ok` ist). **Ausgeblendete Projekte stehen in derselben Liste** mit `hidden: true`; die App filtert. Die Suche im `project_root` sammelt weiterhin **nur** Ordner mit Manifest ein; ein Git-Projekt ohne Manifest steht nur in der Liste, wenn es mit `add_project` hinzugefügt wurde (`source` = `added`, `removable` = `true`). Ist der Zustand nicht `ok`, bleibt der Eintrag sichtbar mit festen Ersatzwerten: die Listen (auch `extras`) leer, `frontend_framework` und `rib_version` `null`, `description` leer |
| `get_project_status` | Git-Stand eines Projekts, **pro Karte nachgeladen** | `path`. Antwort: `git` mit `is_repo`, `branch` (`null` bei losgelöstem HEAD), `detached` (`true` bei losgelöstem HEAD, sonst `false`, `null` wenn unbekannt), `dirty` (`true` auch bei nur nicht verfolgten Dateien) `github_url`, `has_remote` (`true`, wenn es einen Remote `origin` gibt; `null` wenn unbekannt), `is_default_branch` (seit 0.18.0: ist der aktuelle Branch der Standard-Branch, aus `origin/HEAD`, sonst `main` oder `master`; ohne Remote nach den Namen `main` oder `master`; `null` bei losgelöstem HEAD oder ohne Antwort) und `ahead` (Zahl der Commits, die dem gleichnamigen Branch auf `origin` fehlen; gibt es den dort nicht, die auf keiner Ref von `origin` liegen, bei `main` und `master` alle; `null` ohne Remote, bei losgelöstem HEAD, ohne Antwort oder bei Zeitüberschreitung). Ohne `.git` im Projektordner ist `is_repo` `false` und alles andere `null`. Höchstens sechs `git`-Aufrufe, alle mit `--no-optional-locks` und `GIT_TERMINAL_PROMPT=0`, zusammen höchstens 5 s. Wird die Zeit überschritten, stehen die noch fehlenden Felder auf `null`; das ist kein Fehler |
| `open_project` | Programme für ein Projekt starten, wie der Schritt `open_apps` nach dem Erzeugen | `path`; optional `apps` (Liste der IDs, sonst `default_apps` aus den Einstellungen). Antwort: `opened` (IDs) und `failed` (Einträge mit `id` und `reason`; `reason` ist `not_installed`, `not_supported` (zum Beispiel Docker Desktop außerhalb von macOS) oder `start_failed`). Die Reihenfolge ist wie beim Schritt `open_apps`. `apps` mit einer unbekannten ID ist `invalid_request`; eine leere Liste öffnet nichts |
| `project_as_draft` | „Neues Projekt mit diesem Setup“: die Ausstattung als Entwurf laden | `path`. Nur bei `manifest_state` = `ok`, sonst `not_a_rib_project`. Antwort: `draft` mit nur `ecosystems`, `template_options`, `catalog_packages`, `extra_packages` und `folders`, dazu `dropped`: Liste von `{field, value}` (`value` ist der ursprüngliche JSON-Wert: meist Text, aber auch Ja/Nein, Zahl oder Liste) für Werte, die es in dieser Rib-Version nicht mehr gibt (zum Beispiel ein entferntes Add-on oder Paket) und die darum nicht übernommen wurden. **Ohne** Projektname, Beschreibung (`readme_intro`), Zielordner, GitHub-, Docker- und Programmangaben: die gehören zum einzelnen Projekt, nicht zur Ausstattung. Die App übernimmt die Ausstattung ins Formular und lässt den Namen leer; der Entwurf in der Engine entsteht wie bei jedem neuen Projekt, sobald ein Name da ist |
| `add_project` | einen Ordner außerhalb der Suche hinzufügen (die App wählt ihn mit dem Ordnerdialog, Abschnitt 11.5) | `path`. Ein führendes `~` löst die Engine mit `expanduser` auf (der Nutzer kann den Pfad auch von Hand eintippen); die Engine speichert und liefert immer den absoluten Pfad. Prüft: Pfad absolut nach dem Auflösen, Ordner existiert, und entweder ein lesbares Manifest (`manifest_state` = `ok` oder `newer_schema`) **oder** gar kein Manifest, aber ein Git-Repository im Ordner selbst (`.git` als Ordner oder Datei, kein Link); dann ist `manifest_state` = `none`. Ein Unterordner eines Repositorys ohne eigenes `.git`, ein Ordner ohne beides und ein Ordner mit unlesbarem Manifest werden abgelehnt. Sonst `not_a_rib_project`; steht er schon in der Liste, `project_already_listed`. Antwort: der Listeneintrag wie in `list_projects` |
| `hide_project` | Projekt ausblenden oder wieder einblenden (löscht und ändert nichts im Projekt) | `path`, `hidden` (`true` oder `false`). Der Pfad muss in der aktuellen Liste stehen (auch ausgeblendet). Antwort: der Listeneintrag |
| `remove_project` | ein hinzugefügtes oder gemerktes Projekt aus der Liste nehmen (löscht und ändert nichts im Projekt) | `path`. Nur bei `removable: true` (Abschnitt 5.10), sonst `not_removable`. Antwort: `{"removed": true}` |

**Sicherheit (verbindlich):**
- `path` ist immer der echte absolute Pfad aus `list_projects`. Die Engine liest die Liste bei jeder Anfrage neu und vergleicht den aufgelösten Pfad (Symlinks aufgelöst, unter Windows mit `os.path.normcase`) mit den Einträgen. Was nicht darin steht, ergibt `project_not_found`, ebenso ein Ordner, der inzwischen gelöscht oder verschoben wurde. So kann die App keinen beliebigen Ordner öffnen.
- Das Manifest wird nur gelesen (höchstens 1 MB), nie ausgeführt. Ist `.rib` oder `manifest.json` ein Symlink, gilt es als nicht vorhanden (ein geklontes Repository könnte sonst auf eine Datei außerhalb des Projekts zeigen). Felder mit falschem Typ machen nur diesen Eintrag `unreadable`, nicht die ganze Liste. Der angezeigte `name` ist reiner Text: Steuer-, Format- und Zeilenumbruchzeichen (zum Beispiel Rechts-nach-links-Marken) werden entfernt, er wird auf 100 Zeichen gekürzt; bleibt nichts übrig, gilt das Manifest als `unreadable`.
- `github_url` kommt aus `git remote get-url origin` und wird so gebaut: Die URL wird geparst (`https://`, `ssh://git@` und die Kurzform `git@host:pfad`); der Hostname muss **genau** `github.com` sein (keine Teilstring-Prüfung); der Pfad muss aus genau zwei Teilen `<owner>/<repo>` bestehen; ein abschließendes `.git`, Query und Fragment werden entfernt; Benutzername und Passwort in der URL fallen weg. Das Ergebnis ist immer `https://github.com/<owner>/<repo>`. Alles andere ergibt `null`. Die Engine gibt keine andere Remote-URL zurück.
- `git status` läuft mit `-c core.fsmonitor=false`: ein hinzugefügtes Projekt kann eine eigene Git-Konfiguration mitbringen, die beim Statusaufruf sonst ein Programm starten würde. Ohne `.git` im Projektordner ruft die Engine `git` gar nicht auf (ein darüber liegendes Repository zählt nicht).
- Die Antworten enthalten keine Dateiinhalte außer den genannten Manifest-Feldern.

**Neue Fehlercodes** (auch in Abschnitt 7): `project_not_found` (Pfad nicht in der aktuellen Liste oder Ordner fehlt), `not_a_rib_project` (kein lesbares Manifest für diese Anfrage; `details.reason` ist bei `add_project` `path` (leerer, zu langer oder unbrauchbarer Text), `not_absolute`, `not_a_folder`, `no_manifest` (weder Manifest noch Git-Repository; die Meldung nennt beides) oder `manifest_unreadable`, bei `project_as_draft` und den anderen Rib-Funktionen `manifest_none` (Git-Projekt ohne Manifest), `manifest_unreadable`, `manifest_newer_schema` oder `manifest_unusable`), `project_already_listed`. Ein fehlendes oder falsch getyptes Feld (`path`, `hidden`, `apps`) ist wie überall `invalid_request`.

**Für die App (nicht Teil des Vertrags der Engine, aber Voraussetzung):**
- Die Engine beantwortet Anfragen nacheinander. Die App ruft `get_project_status` darum nur für sichtbare Karten ab, höchstens zwei gleichzeitig, und bricht offene Abrufe ab, sobald die Ansicht verlassen wird. Sonst hängen „Starten“ und die Prüfung des Entwurfs hinter den Git-Aufrufen.
- Es gibt heute keinen Ansichtswechsel. Er wird neu entworfen: ein Umschalter „Neues Projekt | Meine Projekte“ als eigene Leiste über dem Arbeitsbereich, **nicht** in der vollen Kopfzeile.
- Karte: Name, `display_path`, Teile und Zusätze als kleine Marken (ohne Rib-Version in der Karte, nur im Tooltip), Branch und Sauber/Geändert (bis zum Laden ein Platzhalter), GitHub-Link, Knöpfe „Starten“ und „Neues Projekt mit diesem Setup“. „Starten“ nennt im Tooltip alle Programme aus `default_apps` (auch Docker, die Engine öffnet sie alle); sind keine eingestellt, ist der Knopf deaktiviert mit Hinweis. Bei `manifest_state` ungleich `ok` ist „Neues Projekt mit diesem Setup“ deaktiviert. Bei `manifest_state` = `none` (ein Git-Projekt, das nicht mit Rib angelegt wurde) zeigt die Karte statt der Teile den ruhigen Hinweis „Kein Rib-Projekt (nur Starten und Git)“ und keine Warnmarke; die Knöpfe „Neues Projekt mit diesem Setup“, „Unterschiede zur Vorlage“, „Optionen nachrüsten“ und „Updates übernehmen“ entfallen, während „Starten“, Commit, Push, „Auf GitHub anlegen“, „Ausblenden“ und „Aus der Liste entfernen“ wie bei jedem Projekt laufen.
- Ausgeblendete Projekte erscheinen nicht in der Liste. Eine Zeile „N ausgeblendet“ schaltet sie sichtbar (dann mit „Wieder einblenden“). „Projekt hinzufügen“ und „Liste neu laden“ stehen fest im Kopf der Ansicht.
- Eine Liste mit `dropped` zeigt nach dem Laden einen kurzen Hinweis im Formular.
- Leere Liste: ein Satz, dass nur Projekte ab Rib 0.9.0 erscheinen und dass die Liste dem Projektordner aus den Einstellungen folgt.

### 5.7 Unterschiede zur Vorlage (seit 0.11.0, Etappe 1a)

Ziel: Rib zeigt für ein Projekt, was sich seit dem Anlegen verändert hat: in der Vorlage, in den Dateien des Projekts oder auf beiden Seiten. Diese Etappe **liest nur**. Sie schreibt nie in ein Projekt, ruft dort kein Programm auf und ändert weder Manifest noch Git. Das Aktualisieren einzelner Dateien folgt später und ist nicht Teil von 0.11.0.

| Nachricht | Zweck | Felder und Antwort |
|---|---|---|
| `project_template_diff` | ein Projekt mit der heutigen Vorlage vergleichen | `path`: ein Pfad aus `list_projects`. Nur bei `manifest_state` = `ok`, sonst `not_a_rib_project` (wie bei `project_as_draft`). Antwort: `template_revision` (`project`: der Stand im Manifest oder `null`, `current`: der heutige), `files` (nur Dateien mit Unterschied, Liste von `{path, state}`, nach `path` sortiert), `counts` (Anzahl je Zustand, dazu `same`), `not_compared` (Liste von Pfaden) |

**So rechnet die Engine:** Sie rendert die heutige Vorlage mit den Angaben aus dem Manifest (`options`, dazu `render.year` und `render.uv_build_range`) in einen temporären Ordner (mit den Zusatzordnern aus `options.folders`) und löscht ihn danach wieder. Dann vergleicht sie je Datei drei Prüfsummen: **Manifest** (so hat Rib die Datei geschrieben), **Projekt** (jetzt) und **Vorlage** (heute). Zeilenenden zählen nicht (CRLF wird wie LF gelesen, Abschnitt 1.7).

| `state` | Bedeutung (Manifest, Projekt, Vorlage) |
|---|---|
| `template_newer` | Die Vorlage hat sich geändert, die Datei im Projekt nicht |
| `yours` | Die Datei im Projekt ist geändert, die Vorlage nicht (auch: die Vorlage hat die Datei gestrichen, du hast sie geändert) |
| `both_changed` | Beide haben sich geändert und sind nicht gleich (auch: die Vorlage bringt eine Datei, an deren Stelle schon eine andere von dir liegt) |
| `new_in_template` | Die Vorlage hat eine Datei, die das Projekt nicht hat und nie hatte |
| `removed_in_template` | Die Vorlage hat die Datei gestrichen, im Projekt liegt sie unverändert |
| `deleted_by_you` | Rib hat die Datei geschrieben, du hast sie gelöscht (oder durch einen Link ersetzt), die Vorlage hat sie noch |

`same` (gleich) steht nur in `counts`, nie in `files`. Dateien, die weder im Manifest noch in der heutigen Vorlage stehen (eigene Dateien, Code, `uv.lock`), erscheinen nirgends. Ist eine Datei im Projekt und in der Vorlage gleich, ist sie `same`, auch wenn beide sich gegenüber dem Manifest geändert haben.

**Nie verglichen (`not_compared`):** `pyproject.toml`, `README.md`, `LICENSE`, `AGENTS.md` und (seit 0.19.0) `go.mod` im Projektordner; in `go.mod` stehen die mit `go get` installierten Treiber. Ihr Inhalt hängt von Angaben ab, die das Manifest nicht hält (Kurzbeschreibung, Lizenz, Name im Lizenztext), oder `uv add` hat die Datei nach dem Rendern umgeschrieben. Ein frischer Render wäre dort kein fairer Vergleich und würde Unterschiede melden, die es nicht gibt. Die Antwort nennt sie, soweit sie im Manifest oder in der heutigen Vorlage vorkommen; die App sagt in einem Satz, warum. Dasselbe gilt für Dateien, die sich nicht lesen lassen. `package.json` und `frontend/package.json` werden verglichen: `npm install` ändert sie nicht.

**Sicherheit (verbindlich):**
- Das Manifest kommt aus einem Ordner, der von irgendwoher kopiert sein kann. Pfade aus `files` gelten nur, wenn sie relativ sind, mit `/` getrennt, ohne `..`, `.`, leere Teile, `\`, `:` oder NUL und höchstens 500 Zeichen lang. Alles andere wird übergangen.
- Gelesen werden nur gewöhnliche Dateien im Projektordner. Ein Link (auch ein Link als Ordner auf dem Weg) zählt als nicht vorhanden; sein Ziel wird nie gelesen.
- Die Optionen aus dem Manifest laufen durch dieselbe Prüfung wie jeder Entwurf (Katalog, Namen, Zusatzordner). Die Vorlage ist die mitgelieferte; ein Projekt bringt nie eigene Vorlagen mit.
- Die Antwort enthält Pfade, Zustände, Zahlen und Revisionen, **keine Dateiinhalte**.

**`project_update_check` (seit 0.19.0).** Feld `path` wie oben; Antwort `{"available": bool}`. `true` nur, wenn `project_update_preview` mindestens eine Datei zum Übernehmen hätte (`replace` oder `create`). Ist der Vergleich nicht möglich, `false`. Schreibt nichts. Die App fragt nach `list_projects` nur für Einträge mit `template_changed` = `true`, eine Anfrage nach der anderen, und zeigt das Zeichen „Neuerungen möglich“ erst bei `true`.

**Wann es nicht geht:** Gibt es einen Wert, den diese Rib-Version nicht mehr kennt (entferntes Add-on oder Paket, unbekannte Option, ungültiger Name), oder lässt sich die Vorlage nicht rendern, antwortet die Engine mit `diff_not_possible` und `details.reason`: `options_not_supported` (dazu `dropped`: Liste von `{field, value}` wie bei `project_as_draft`), `render_failed` oder `template_missing`. Es gibt keinen Teilvergleich: ein Render mit anderen Optionen zeigt Unterschiede, die keine sind.

**Für die App (nicht Teil des Vertrags der Engine, aber Voraussetzung):**
- Die Engine beantwortet Anfragen nacheinander, und das Rendern dauert einen Moment. Die App ruft `project_template_diff` darum nur auf Klick auf, nie für die ganze Liste, und sperrt währenddessen die anderen Aktionen der Karte.
- Solange es keinen Knopf zum Aktualisieren gibt, steht in der App nirgends „Update“ oder „aktualisieren“. Die Texte sagen, was Sache ist („Die Vorlage hat sich geändert, deine Datei nicht“), nicht was die App tun könnte.
- Eigene Dateien erscheinen nicht. Die App sagt das in einem Satz.
- Mit `template_revision.project` = `current` und `files` leer: „Dein Projekt entspricht der heutigen Vorlage.“

### 5.8 Optionen nachrüsten (seit 0.11.0, Etappe 1b)

Ziel: Ein Projekt bekommt Optionen, die es beim Anlegen nicht hatte. Nur **rein additive** Optionen gehen: `ci` (`.github/workflows/ci.yml`), `dockerfile` (`Dockerfile`, `.dockerignore`, bei Frontend dazu `nginx.conf` bzw. `frontend/Dockerfile`, `frontend/.dockerignore`, `frontend/nginx.conf`) und `agents_md` (`AGENTS.md`). Rib legt nur Dateien an, die es noch nicht gibt. Es überschreibt, ändert und löscht nie eine vorhandene Datei. Committen, Pushen und Zusammenführen bleiben bei der Nutzerin oder dem Nutzer.

| Nachricht | Zweck | Felder und Antwort |
|---|---|---|
| `project_addition_preview` | zeigen, was nachgerüstet würde; **schreibt nichts** | `path` (aus `list_projects`, Manifest `ok`), `options` (Liste, optional), `without_git` (bool, Standard `false`). Antwort: `available` (Optionen, die das Projekt noch nicht hat), `options`, `would_add` (Pfade), `would_skip` (`{path, reason}`), `git` (`is_repo`, `branch`, `detached`, `dirty`), `blocked` (`null` oder Grund), `branch` (Name des Branches, den Rib anlegen würde, oder `null`), `checks` (Namen der Prüfungen). Ohne `options` sind nur `available`, `git` und `blocked` gefüllt |
| `add_to_project` | nachrüsten (streamend wie `generate`) | `path`, `options` (nicht leer), `without_git` (bool), `run_checks` (bool, Standard `true`). Antwort: `branch`, `previous_branch` (oder `null` ohne Repo), `added`, `skipped` (`{path, reason}`), `checks` (`{name, ok}`) |

`available` ist, was im Manifest unter `options.template_options` nicht `true` ist. Unbekannte Optionen und eine leere Liste ergeben `invalid_request`. Eine Option, die das Projekt schon hat, ergibt `refit_blocked` mit `reason` = `already_enabled` (dazu `options`).

**Vorbedingungen (`blocked` in der Vorschau, `refit_blocked` mit `details.reason` bei `add_to_project`):**

| `reason` | Bedeutung |
|---|---|
| `not_a_repo` | kein Git-Repo; geht nur mit `without_git: true` (dann kein Branch) |
| `dirty` | der Arbeitsbaum ist nicht sauber |
| `detached` | ein Commit ist ausgecheckt, kein Branch |
| `git_unknown` | der Git-Stand ließ sich nicht lesen |
| `nothing_to_add` | alles Neue ist schon da oder im Weg (siehe `would_skip`) |
| `branch_taken` | `rib-refit` bis `rib-refit-9` gibt es schon |
| `already_enabled` | nur bei `add_to_project` und der Vorschau mit `options` |

**So rechnet die Engine:** Sie rendert das Projekt zweimal in einen temporären Ordner, einmal mit den Optionen aus dem Manifest, einmal mit den gewählten dazu. Neu ist, was nur der zweite Render hat. Dateien, die beide haben und die sich nur unterscheiden (README), werden nie angefasst. Liegt an einem Zielpfad schon etwas (`exists`: Datei, Ordner oder Link; `link`: ein Ordner auf dem Weg ist ein Link; `not_a_folder`: eine Datei liegt, wo ein Ordner sein müsste), wird er übersprungen und steht in `skipped`.

**Ablauf von `add_to_project`** (Fortschritt und Ausgabe wie in Abschnitt 6, die erste Meldung kündigt die Schritte an): `check_state`, `create_branch` (`git switch -c rib-refit`, bei Kollision `-2` bis `-9`; entfällt ohne Repo), `write_files` (jede Datei wird exklusiv angelegt, nie überschrieben), `write_manifest` (atomar; die Optionen werden `true`, die neuen Dateien mit Prüfsumme eingetragen, `template_revision` bleibt), `run_checks`. Die Prüfungen sind bei Python `uv run pytest -q`, `uv run ruff check .`, `uv run ty check`, bei Frontend im Frontend-Ordner `npm run lint`, `npm test`, `npm run build`. **Eine fehlgeschlagene Prüfung macht die Antwort nicht zum Fehler**: `ok` bleibt `true`, die Prüfung steht mit `ok: false` in `checks`. Danach liefert `project_template_diff` für die hinzugefügten Dateien keine Unterschiede.

**Rollback:** Schlägt `create_branch`, `write_files` oder `write_manifest` fehl, nimmt Rib zurück, was diese Anfrage selbst gemacht hat: die neuen Dateien und Ordner, das alte Manifest und den neuen Branch (`git switch` zurück, `git branch -d`). Sonst nichts. Die Antwort ist `step_failed` mit `details.step` und `details.rolled_back` (`true`, wenn alles zurückgenommen werden konnte).

**Sicherheit (verbindlich):** Es werden nur Dateien aus der mitgelieferten Vorlage geschrieben. Ein Link auf dem Weg wird nie verfolgt. Die Antworten enthalten Pfade, Namen und Zahlen, keine Dateiinhalte und nie die GitHub-Adresse. Rib speichert und fragt keine Zugangsdaten.

**Für die App:** Vorschau zeigen und ausdrücklich bestätigen lassen, bevor `add_to_project` läuft; der Fortschritt kommt in der Konsole. Danach den Git-Stand der Karte neu laden.

### 5.9 Dateien aus der Vorlage übernehmen (seit 0.12.0, Etappe 2a)

Ziel: Rib bringt die heutige Vorlage in ein Projekt, soweit das sicher geht. Es ersetzt nur Dateien, die das Projekt noch genau so hat, wie Rib sie geschrieben hat (Prüfsumme wie im Manifest), und legt neue Dateien der Vorlage an, wenn der Pfad frei ist. Alles, was die Nutzerin oder der Nutzer angefasst hat, bleibt unberührt. Rib löscht nie eine Datei. Rib committet hier nichts: Committen und Pushen sind eigene Anfragen (Abschnitte 5.11 und 5.12), Zusammenführen bleibt bei der Nutzerin oder dem Nutzer.

| Nachricht | Zweck | Felder und Antwort |
|---|---|---|
| `project_update_preview` | zeigen, was übernommen würde; **schreibt nichts** | `path` (aus `list_projects`, Manifest `ok`), `files` (Liste von Pfaden, optional; ohne sie gelten alle übernehmbaren). Antwort: `update` (`{path, action}` mit `action` = `replace` oder `create`), `skip` (`{path, state, reason}`: Dateien, die Rib nicht übernimmt; `state` wie in Abschnitt 5.7: `yours`, `both_changed`, `deleted_by_you`, `removed_in_template`; `reason` = `changed_by_you`, `both_changed`, `deleted_by_you`, `removed_in_template`, bei `create` mit Hindernis `exists`, `link` oder `not_a_folder`), `by_hand` (Dateien, die Rib nie übernimmt: dieselben wie `not_compared` in Abschnitt 5.7, also `pyproject.toml`, `README.md`, `LICENSE`, `AGENTS.md`, soweit sie im Manifest oder in der Vorlage vorkommen, dazu Dateien, die sich nicht lesen lassen), `git`, `blocked` (`null` oder Grund), `branch`, `checks` (Namen der Prüfungen, die laufen würden), `needs_install` (`true`, wenn eine `package.json` ersetzt oder angelegt würde; gezählt wird jede Datei mit dem Namen `package.json`, auch in Unterordnern) |
| `update_from_template` | übernehmen (streamend wie `generate`) | `path`, `files` (optional wie oben), `run_checks` (bool, Standard `true`). Antwort: `branch`, `previous_branch`, `replaced`, `created` (Pfade), `skipped` (`{path, reason}`), `checks` (`{name, ok}` oder `{name, skipped}`), `needs_install` (bool), `revision_updated` (bool) |

**Git ist Pflicht.** Anders als beim Nachrüsten (5.8) gibt es hier kein `without_git`: Rib überschreibt vorhandene Dateien, und der eigene Branch ist der Weg zurück. Ohne Repo ergibt die Vorschau `blocked` = `not_a_repo`.

**Was übernommen wird:** `template_newer` (die Vorlage hat sich geändert, die Datei im Projekt nicht) wird ersetzt (`replace`). `new_in_template` wird angelegt (`create`), wenn der Pfad frei ist (`exists`, `link` und `not_a_folder` wie in 5.8 sonst). Nichts anderes: `yours`, `both_changed`, `deleted_by_you` und `removed_in_template` bleiben unangetastet und stehen in `skip` (Rib meldet die entfallene Datei, löscht sie aber nie). `pyproject.toml`, `README.md`, `LICENSE` und `AGENTS.md` werden nie übernommen (Abschnitt 5.7, `not_compared`), ebenso Dateien, die sich nicht lesen lassen; sie stehen in `by_hand`.

**Vorbedingungen (`blocked`, bei `update_from_template` `refit_blocked` mit `details.reason`):** wie in 5.8 `not_a_repo` (ohne Ausnahme), `dirty`, `detached`, `git_unknown`, `branch_taken`; statt `nothing_to_add` gilt `nothing_to_update` (die Auswahl enthält nichts, was übernommen werden kann). `already_enabled` gibt es hier nicht.

**`files`:** Eine Liste von Texten, nicht leer, jeder genau ein Pfad aus `update` der Vorschau ohne Auswahl. Alles andere (kein Text, unbekannter Pfad, `..`, ein Pfad aus `skip` oder `by_hand`, Doppelte) ergibt `invalid_request` mit `details.field` = `files` und `details.path`; es wird nichts geschrieben.

**Ablauf von `update_from_template`** (Fortschritt wie in Abschnitt 6, die erste Meldung kündigt die Schritte an): `check_state`, `create_branch` (wie in 5.8), `write_files`, `write_manifest`, `run_checks`.
- `write_files` prüft **jede Datei unmittelbar vor dem Schreiben noch einmal**: Eine zu ersetzende Datei muss noch die Prüfsumme aus dem Manifest haben, ein Pfad zum Anlegen muss frei sein. Hat sich seit der Vorschau etwas geändert, ergibt das den Fehler `file_changed` (`details.path`), und bis dahin Geschriebenes wird zurückgenommen. Vor dem Ersetzen sichert die Engine den alten Inhalt im Speicher; ersetzt wird atomar (temporäre Datei, dann umbenennen).
- `write_manifest` (atomar): die Prüfsummen der ersetzten und angelegten Dateien werden erneuert. `template_revision` und `rib_version` stehen danach auf dem heutigen Stand, **nur wenn** ein erneuter Vergleich keine Datei mehr als `template_newer` oder `new_in_template` findet (`revision_updated` = `true`). Sonst bleiben beide, damit die Vorlagenzeile nicht mehr verspricht, als stimmt.
- `run_checks`: wie in 5.8 (Python `uv run pytest -q`, `uv run ruff check .`, `uv run ty check`; Frontend `npm run lint`, `npm test`, `npm run build`). Rib führt **nie** `npm install` oder `uv sync` aus. Wurde eine `package.json` ersetzt (`needs_install` = `true`), laufen die npm-Prüfungen nicht; sie stehen mit `skipped: "needs_install"` in `checks`, und die App sagt, dass danach `npm install` nötig ist. **Eine fehlgeschlagene Prüfung macht die Antwort nicht zum Fehler** und nimmt nichts zurück: Die Änderungen bleiben auf dem Branch, die Prüfung steht mit `ok: false` in `checks`.

**Rollback:** Schlägt `create_branch`, `write_files` oder `write_manifest` fehl (auch mit `file_changed`), stellt Rib her, was diese Anfrage selbst geändert hat: ersetzte Dateien (aus der Sicherung im Speicher), angelegte Dateien und Ordner, das alte Manifest und den neuen Branch (`git switch` zurück, `git branch -d`). Sonst nichts. Fehler wie in 5.8 mit `details.rolled_back`.

### 5.10 Kleinere Änderungen in 0.12.0

**Manifest (Abschnitt 1.7).** `options` hält bei neuen Projekten zwei Felder mehr: `description` (die Kurzbeschreibung aus `github.description`, Text, leer, wenn keine) und `license` (die Lizenz-ID aus `github.license`, oder `null`). Alte Projekte behalten ihr Manifest; fehlen die Felder, gilt `""` und `null`. Es gibt keine Änderung am Vergleich: Die Dateien aus `not_compared` bleiben unverglichen. Ein Name für den Lizenztext (Inhaber) wird nicht gespeichert; er käme nur mit einer gewählten Lizenz ins Manifest, nie als Rechner- oder Benutzername.

**`project_as_draft` (Abschnitt 5.6).** Die tatsächlichen Pakete des Projekts gelten, nicht der Stand des Manifests: Die Engine liest die `pyproject.toml` des Projekts (nur lesend; nicht gelesen wird sie, wenn sie ein Link oder größer als 1 MB ist). Ein Paket aus `[project].dependencies` oder aus der Gruppe `dev` unter `[dependency-groups]`, dessen Name (nach pip-Regel: Groß-/Kleinschreibung und `-`, `_`, `.` zählen gleich) zu einem Katalogpaket gehört, wird `catalog_packages`; ein Katalogpaket aus dem Manifest, das nicht mehr in der Datei steht, entfällt. Alles andere aus `[project].dependencies` kommt als `extra_packages` (mit Versionsangabe, wie die Datei sie hat; höchstens 20, bei mehr steht der Rest in `dropped`); die Gruppe `dev` liefert nie Extras. Pakete, die ein gewähltes Add-on selbst mitbringt (`auto_packages` des Add-ons), werden übergangen, es sei denn, das Manifest führt sie auch unter `catalog_packages`. Was `validate_draft` für `extra_packages` ablehnt, steht einzeln in `dropped` (`field` = `extra_packages`, `value` = die Zeile der Datei): Marker (`;`), Links und Git (`@`, `://`, `git+`), Pfade, doppelte Namen. Eine Zeile mit Marker oder Link zählt nie als Katalogpaket. Ist die `pyproject.toml` nicht vorhanden, nicht lesbar, zu groß, ein Link oder ohne `[project]`, fällt die Antwort auf die Pakete aus dem Manifest zurück; `project_as_draft` bricht dann nicht ab. Der Vergleich mit der Vorlage (Abschnitt 5.7, 5.9) liest die Datei nie und rechnet weiter mit dem Manifest.

**`template_changed` in `list_projects` (Abschnitt 5.6).** Jeder Eintrag hat das Feld `template_changed`: `true`, wenn der Vorlagenstand im Manifest (`template_revision`) vom heutigen abweicht, `false`, wenn beide gleich sind, `null`, wenn das Manifest nicht lesbar ist (`manifest_state` ungleich `ok`) oder keinen Vorlagenstand hat. Verglichen werden zwei kurze Prüfsummen; es wird nichts gerendert und kein Projektordner außer dem Manifest gelesen. `true` heißt nur „die Vorlage hat sich seit dem Anlegen geändert“, nicht „für dieses Projekt gibt es etwas zu übernehmen“: das zeigt erst `project_template_diff`. Die Felder `template_changed` stehen auch in den Antworten von `add_project` und `hide_project` (sie liefern einen Listeneintrag). Die App zeigt bei `true` ein kleines Zeichen an der Karte („Neuerungen möglich“), das den Dialog „Unterschiede zur Vorlage“ öffnet.

**`list_projects` und `remove_project` (Abschnitt 5.6).** Jeder Eintrag hat das Feld `removable`: `true`, wenn die Suche den Ordner nicht findet (er liegt außerhalb des Projektordners aus den Einstellungen: hinzugefügt oder gemerkt), sonst `false`. Bei einem Ordner, den die Suche findet, wäre „entfernen“ gleich „ausblenden“, denn er käme sofort wieder. `remove_project` nimmt `path`, entfernt den Eintrag aus den Listen `added`, `remembered` und `hidden` und lässt den Ordner unberührt. Antwort: `{"removed": true}`. Bei `removable: false` oder einem Pfad, der nicht in der Liste steht, kommt `not_removable` (Pfad nicht in der Liste: `project_not_found` wie bei den anderen Anfragen).

### 5.11 Commit aus Rib (seit 0.13.0, Etappe 2b)

Ziel: Die Pille „Nicht committet“ an der Karte öffnet einen Dialog, in dem die Nutzerin oder der Nutzer Dateien auswählt und eine Nachricht bestätigt. **Rib committet nie von sich aus**, nie nach einem Refit und nie ohne eine Anfrage `commit_project`, die die Dateien einzeln nennt. Jedes gelistete Projekt geht, auch ohne Manifest.

| Nachricht | Zweck | Felder und Antwort |
|---|---|---|
| `project_commit_preview` | zeigen, was committet werden könnte; **schreibt nichts** | `path`. Antwort: `branch`, `detached`, `has_remote`, `identity` (`{name, email}`, je `true` oder `false`, die Werte selbst nie), `changes` (`{path, state, suspicious}`; `state` = `modified`, `new`, `deleted` oder `renamed`; `suspicious` = der Name sieht nach einem Schlüssel oder Zugangsdaten aus), `left_out` (Pfade von Ordnern mit eigenem Repository; höchstens 50), `suggested_message`, `blocked` (`null` oder Grund) |
| `commit_project` | committen (streamend wie `generate`) | `path`, `files` (Liste von Pfaden aus `changes`, nicht leer, jeder genau einmal), `message` (Text, 1 bis 5000 Zeichen, ohne NUL). Antwort: `branch`, `committed` (Pfade), `commit` (kurzer Hash), `has_remote` |

**Jede Datei einzeln.** `changes` kommt aus `git status --porcelain=v1 -z --untracked-files=all`: Neue Ordner erscheinen als einzelne Dateien, Umlaute bleiben lesbar. `suspicious` prüft nur Namen (`.env*` außer `.env.example`/`.sample`/`.template`/`.dist`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.keystore`, `*.jks`, `id_rsa*`, `id_ed25519*`, `id_ecdsa*`, `id_dsa*` ohne `.pub`, `.netrc`, `.pypirc`, Namen mit `credentials` oder `secret`, Dateien in `.ssh`, `.aws`, `.gnupg`), nie den Inhalt. Die App wählt solche Dateien standardmäßig ab und sagt, dass nur Namen geprüft werden.

**Vorbedingungen (`blocked`, bei `commit_project` Fehler `publish_blocked` mit `details.reason`):** `not_a_repo`, `git_unreadable`, `detached`, `operation_in_progress` (Merge, Rebase, Cherry-pick, Revert oder Konflikte), `already_staged` (die Nutzerin oder der Nutzer hat schon Dateien vorgemerkt; Rib baut diese Vormerkung nie um), `identity_missing` (Git-Name oder E-Mail fehlt; Rib setzt nichts und zeigt nur die zwei Befehle `git config --global user.name` und `git config --global user.email`, ohne Werte), `too_many_changes` (mehr als 500), `nothing_to_commit`.

**Was Rib tut:** Schritte `check_state`, `stage_files`, `commit`. Vorgemerkt wird nur mit `git --literal-pathspecs add -- <Dateien>` (ein Name wie `[ab].txt` ist nie ein Muster), committet nur mit `git commit -m <Nachricht>` (die Nachricht ohne Leerraum an den Enden). **Nie** `add -A`, `-a`, `--amend`, `--no-verify`. Hooks des Projekts laufen wie im Terminal, ihre Ausgabe steht in den `output`-Zeilen. Git bekommt kein Terminal (`GIT_TERMINAL_PROMPT=0`, keine Eingabe); Commit hat eine feste Zeitgrenze (600 s), danach wird abgebrochen. Eine Datei aus `files`, die seit der Vorschau keine Änderung mehr ist, ergibt `file_changed` (`details.path`), und nichts wird vorgemerkt.

**Scheitert der Commit** (ein Hook, eine Signierabfrage, die Zeitgrenze), nimmt Rib seine eigene Vormerkung zurück (`git reset -q -- <Dateien>`; Dateiinhalte bleiben, wie ein Hook sie hinterlassen hat) und antwortet `commit_failed` mit `details`: `step`, `exit_code`, `timed_out` (bool), `output` (letzte Zeilen). Ändert ein Hook Dateien (zum Beispiel ein Formatierer), erscheinen sie in der nächsten Vorschau als Änderungen; die App lädt die Vorschau neu und bietet „Erneut committen“ an.

### 5.12 Push aus Rib (seit 0.13.0, Etappe 2b)

Push ist **immer ein eigener Schritt mit eigener Bestätigung**, auch direkt nach einem Commit. Es gibt nur den Remote `origin`.

| Nachricht | Zweck | Felder und Antwort |
|---|---|---|
| `project_push_preview` | zeigen, was gepusht würde; **schreibt nichts, holt nichts** | `path`. Antwort: `branch`, `detached`, `has_remote`, `github_url` (nur bei GitHub, Abschnitt 5.6; sonst `null`, die App zeigt dann das Wort „origin“), `upstream` (hat der Branch ein Gegenstück auf dem Remote?), `ahead` (wie in 5.6: was dem Branch auf `origin` fehlt), `dirty` (offene Änderungen; sie werden **nicht** mitgepusht, nur Commits), `is_default_branch` (aus `origin/HEAD`, sonst `main` oder `master`), `blocked` |
| `push_project` | pushen (streamend) | `path`. Antwort: `branch`, `pushed` (= `ahead`), `upstream_set` (bool), `github_url` |

**Vorbedingungen:** `not_a_repo`, `git_unreadable`, `detached`, `no_remote`, `nothing_to_push` (`ahead` = 0), bei `push_project` als `publish_blocked`.

**Was Rib tut:** Schritte `check_state`, `push`. Mit Upstream `git push`, ohne Upstream `git push -u origin <Branch>`. **Nie** `--force`, `--force-with-lease`, `--no-verify`; Rib holt, führt zusammen und rebased nie. Hooks (zum Beispiel pre-push) laufen und ihre Ausgabe steht in den Zeilen. Feste Zeitgrenze 600 s.

**Die Adresse des Remotes verlässt Rib nie:** Weder Antwort noch Ausgabezeilen enthalten sie. Zeilen, die mit `To ` beginnen, entfallen, die Adresse selbst wird durch `origin` ersetzt, Benutzername und Passwort in einer Adresse fallen weg.

**Fehler (`details`: `step`, `exit_code`, `timed_out`, `output`):** `push_rejected` (der Remote hat Neueres; nichts wurde gepusht, die Nutzerin oder der Nutzer holt es im Terminal), `push_auth` (Anmeldung oder Rechte fehlen; steht in der Ausgabe „repository not found“, kommt zusätzlich `details.reason` = `repository_not_found`, denn GitHub meldet das sowohl für ein gelöschtes Repository als auch für eines, das das angemeldete Konto nicht sehen darf; Rib prüft das nicht übers Netz), `push_hook_failed` (ein pre-push-Hook scheiterte; erkannt daran, dass der Hook existiert und kein anderer Grund passt), `push_failed` (alles andere, auch die Zeitgrenze). Rib speichert nie Zugangsdaten.

### 5.13 GitHub-Repo nachträglich anlegen (seit 0.13.0, Etappe 2b)

Nur für Projekte mit Git und **ohne** Remote `origin`. Es wird nichts gepusht; der Push bleibt Abschnitt 5.12 mit eigener Bestätigung.

| Nachricht | Zweck | Felder und Antwort |
|---|---|---|
| `project_github_preview` | Vorschläge und Hindernisse; **schreibt nichts** | `path`. Antwort: `repo_name` (Vorschlag aus dem Ordnernamen, nur `A-Z a-z 0-9 . _ -`), `visibility` (immer `private` als Vorschlag), `description` (aus dem Manifest, wenn es eine Zeile ist, sonst leer), `has_commits`, `blocked` (`null`, `not_a_repo`, `has_remote`, `gh_missing`, `gh_not_logged_in`) |
| `create_github_repo` | anlegen (streamend) | `path`, `repo_name` (1 bis 100 Zeichen aus `A-Z a-z 0-9 . _ -`, nicht `.` oder `..`), `visibility` (`private` oder `public`, Pflicht), `confirm_public` (muss `true` sein, wenn `visibility` = `public`; sonst `invalid_request`, `details.field` = `confirm_public`), `description` (optional, eine Zeile, höchstens 350 Zeichen; Zeilenumbrüche ergeben `invalid_request`). Antwort: `repo_url` (nur eine saubere GitHub-Adresse, sonst `null`), `visibility`, `has_commits` |

Schritte `check_state`, `create_repo`: `gh repo create <Name> --private|--public --source . --remote origin [--description …]` mit der vorhandenen `gh`-Anmeldung; das Konto ist das angemeldete (keine Organisationen in 0.13.0). Vergebener Name: `repo_name_taken`. Hindernisse bei der Ausführung: `publish_blocked` mit demselben `reason` wie `blocked`. Ohne Commit lässt sich das Repo anlegen, der Push danach ist `nothing_to_push`.

### 5.14 Verknüpfung zum Remote lösen (seit 0.13.0)

| Nachricht | Zweck | Felder und Antwort |
|---|---|---|
| `unlink_remote` | entfernt den Eintrag `origin` aus der Git-Konfiguration des Ordners (`git remote remove origin`) | `path`. Antwort: `unlinked: true` |

Das ist alles: keine Datei, kein Commit, kein Branch und kein anderer Remote wird angefasst, und es geht nichts übers Netz. Es wird immer nur `origin` entfernt, nie ein Name aus der Anfrage. Die App bietet das an, wenn ein Push mit `push_auth` und `details.reason` = `repository_not_found` scheiterte (Abschnitt 5.12), danach lässt sich über `create_github_repo` (Abschnitt 5.13) ein neues Repository anlegen. Hindernisse: `publish_blocked` mit `details.reason` = `not_a_repo` oder `no_remote`. Scheitert Git selbst, kommt `remote_unlink_failed` (`details`: `step` = `unlink`, `exit_code`, `output` ohne Remote-Adresse); der Ordner bleibt dann unverändert.

Bei einem Push-Fehler mit `details.reason` = `repository_not_found` ist `message` ein eigener Satz („GitHub findet unter der gespeicherten Adresse kein Repository. Es wurde nichts gepusht, dein Commit ist auf diesem Rechner gesichert.“, Textschlüssel `project.push_repo_missing`) statt des allgemeinen `error.push_auth`.

### 5.15 Docker-Images nachträglich zu Docker Hub (seit 0.15.0)

Für ein gelistetes Rib-Projekt (Manifest `ok`; sonst `not_a_rib_project`), das schon ein Dockerfile hat. Bauen, Taggen und Pushen sind **eine** Aktion mit **einer** Bestätigung; der Push beginnt erst, wenn alle Images gebaut sind. Nur Docker Hub, kein ghcr.io.

| Nachricht | Zweck | Felder und Antwort |
|---|---|---|
| `project_docker_preview` | zeigen, was gebaut und gepusht würde; **schreibt nichts, startet nichts** | `path`. Antwort: `images` (Liste von `{image, folder, dockerfile, dockerfile_found}`), `missing` (Pfade der fehlenden Dockerfiles, relativ zum Projekt), `docker_running` (bool oder `null`), `hub_signed_in` (`true`/`false`, oder `null`, wenn Docker die Anmeldung nicht lesen ließ), `hub_user` (der Name, mit dem Docker bei Docker Hub angemeldet ist, als Vorschlag, sonst `null`), `blocked` (`null`, `no_dockerfile`, `invalid_name`, `docker_not_running`; in dieser Reihenfolge geprüft) |
| `push_docker_project` | bauen, taggen, pushen (streamend) | `path`, `docker_hub_user` (Pflicht; gleiche Regeln und Normalisierung wie `docker_hub_user` im Entwurf: 4 bis 30 Kleinbuchstaben und Ziffern; sonst `invalid_request` mit `details.field` = `docker_hub_user`). Antwort: `image_refs` (Liste `<Name>/<Image>:latest`), `hub_user`, `unchanged` (`true`, wenn Docker Hub alle Images schon hatte, also nichts Neues ankam. Nach dem Bauen vergleicht die Engine je Image den Inhalt (Ebenen, Container-Einstellungen User, Env, Cmd, Entrypoint, WorkingDir, ExposedPorts, Volumes, Labels, Healthcheck, StopSignal und Plattform) mit dem, was Docker Hub unter dem Namen hat (`docker buildx imagetools inspect --format '{{json .Image}}'`); der Digest des Images zählt nicht, er ändert sich bei jedem Bau. Ist der Inhalt gleich, entfallen `docker tag` und `docker push` für dieses Image. Bei jedem Zweifel wird hochgeladen. Sonst gilt `true`, wenn jede Schicht beim Hochladen schon vorhanden war; im Zweifel `false`: die Engine behauptet es nur, wenn zu jeder Schicht „Layer already exists“ gemeldet wurde) |

**Images:** wie beim Erzeugen. Der Name stammt aus dem **Projektnamen im Manifest** (nicht aus dem Ordnernamen, damit er zu früheren Pushes passt), nach den Regeln aus Abschnitt 4; ergibt er keinen gültigen Namen, ist `blocked` = `invalid_name`. Ein Teil gibt ein Image `<slug>` aus dem Projektordner; Python plus Frontend geben `<slug>` (Ordner `.`) und `<slug>-frontend` (Ordner `frontend/`).

**Dockerfile:** Maßgeblich ist die Datei auf der Platte, nicht das Manifest. Eine Datei oder ein Ordner, der ein Link ist, zählt als fehlend. Projekte ohne Rib-Manifest sind in 0.15.0 ausgeschlossen.

**Was Rib tut:** Schritte `check_state`, `build_docker_image`, `push_docker_image`. Je Image `docker build -t <Image> <Ordner>` (Zeitgrenze 1800 s), danach je Image `docker tag <Image> <Name>/<Image>:latest` und `docker push …` (1800 s). Gebaut wird der **Stand der Platte** (auch nicht committete Dateien, soweit nicht in `.dockerignore`), nicht der letzte Commit. Rib speichert und liest keine Zugangsdaten: Es nutzt die vorhandene Docker-Anmeldung und liest nur Server- und Benutzernamen, um `hub_user` vorzuschlagen.

**Link auf der Karte (`docker_hub_urls`, seit 0.16.0).** Nach einem **erfolgreichen** Push zu Docker Hub merkt sich Rib die öffentlichen Seiten der Images (`https://hub.docker.com/r/<Name>/<Image>`, ohne Tag, eine oder zwei) in `state.yaml` unter `docker_hub_links`, nach dem aufgelösten Projektpfad. Das gilt für `push_docker_project` und für `generate`/`resume` mit Docker-Push (`image_refs`). Es steht **nichts** im Projektordner und nichts im Manifest, der Git-Baum wird nicht schmutzig. Nur einfache Verweise der Form `<Name>/<Image>[:<Tag>]` zählen; `ghcr.io/…` und alles andere wird nicht gemerkt. Ein neuer Push ersetzt die Einträge des Projekts; ein fehlgeschlagener ändert nichts. `list_projects` (und die Antworten von `add_project`, `hide_project`) liefern sie als `docker_hub_urls`: Liste von Adressen, leer, wenn nichts gemerkt ist. Wird ein Projekt aus der Liste entfernt (`remove_project`) oder in den Papierkorb gelegt (`delete_project`), fällt der Eintrag weg. Der Benutzername steckt in der Adresse; Passwörter und Token speichert Rib weiterhin nie.

| Nachricht | Zweck | Felder und Antwort |
|---|---|---|
| `unlink_docker_hub` | den gemerkten Link entfernen. Betrifft **nur** den lokalen Eintrag; Docker Hub und der Projektordner bleiben unberührt | `path` (ein gelistetes Projekt; sonst `project_not_found`). Antwort: `unlinked: true`, auch wenn nichts gemerkt war |

**Fehler:** `publish_blocked` (`details.reason` = `no_dockerfile` mit `details.missing`, oder `invalid_name`), `docker_not_running`, `step_failed` (`details`: `step`, `exit_code`, `output`; bei Build oder Push), `docker_push_denied` (Abschnitt 7). Ein Image, das schon gebaut oder gepusht ist, bleibt bei einem späteren Fehler bestehen; Rib löscht nichts.

### 5.16 Projekt löschen (seit 0.16.0)

Rib löscht nie endgültig. Es verschiebt den Projektordner in den **Papierkorb des Systems** (Bibliothek `send2trash`); was dort liegt, holt der Nutzer selbst zurück oder leert es selbst. Es gibt keinen Rückfall auf endgültiges Löschen und kein Kopieren über Laufwerke.

| Nachricht | Zweck | Felder und Antwort |
|---|---|---|
| `project_delete_preview` | zeigt, was das Löschen bedeutet; **schreibt nichts, verschiebt nichts** | `path`. Antwort: `path` (aufgelöster Pfad), `display_path` (für die Anzeige), `name` (Ordnername, den der Nutzer eintippen muss), `blocked` (`null` oder ein Grund, siehe unten), `git` (wie `get_project_status`; `null`, wenn `blocked` gesetzt ist; unbekannte Werte bleiben `null` und gelten nie als „sauber") |
| `delete_project` | verschiebt den Ordner in den Papierkorb | `path`, `confirm_name` (muss dem Ordnernamen genau entsprechen, Groß- und Kleinschreibung zählt, Unicode-Schreibweisen NFC/NFD sind gleich). Antwort: `trashed: true`, `name` |

**Prüfung zum Zeitpunkt der Aktion:** `delete_project` verlässt sich nie auf die Vorschau. Die Engine sucht das Projekt noch einmal in der Liste (`project_not_found`, wenn es nicht mehr dort ist), vergleicht den Namen selbst (`name_mismatch`) und prüft die Sperren noch einmal (`delete_blocked`).

**Sperren** (`details.reason` bei `delete_blocked`, in `blocked` der Vorschau): `linked` (der Ordner oder ein Teil seines Pfades ist ein Link), `other_drive` (anderes Laufwerk als der Home-Ordner, auch ein unter Home eingehängtes; die Nummer des Laufwerks nicht lesbar zählt ebenso), `protected` (der Ordner ist oder enthält den Home-Ordner, den Projekteordner `project_root`, den Ordner der Einstellungen oder des Zustands von Rib oder den Vorlagenordner), `contains_projects` (im Ordner liegt ein weiteres gelistetes Projekt).

**Ergebnis:** Erfolg nur, wenn der Papierkorb keinen Fehler meldet **und** der Ordner danach weg ist; dann verschwindet das Projekt aus `added_projects`, `known_projects` und `hidden_projects`. Meldet der Papierkorb Erfolg, der Ordner ist aber noch da: `trash_failed` mit `details.reason` = `not_moved`. Fehler und Ordner noch da: `trash_failed` (`details.reason` = Name des Fehlertyps), das Projekt bleibt gelistet. Fehler, aber der Ordner ist weg: `trash_uncertain` (das Projekt wird aus der Liste genommen; der Nutzer soll im Papierkorb nachsehen). Git-Remote, GitHub-Repository und Docker-Images werden nie angefasst.

### 5.17 Hinweis auf eine neuere Rib-Version (seit 0.16.0)

Rib sagt nur Bescheid. Es lädt nichts herunter, installiert nichts und öffnet nichts von selbst. Die einzige Anfrage nach außen ist **eine** anonyme Abfrage der öffentlichen Release-Liste von GitHub (`api.github.com`, feste Adresse, Zeitgrenze 5 s, höchstens 1 MB Antwort). Sie trägt nur den User-Agent `Rib/<Version>`, keine Anmeldung und keine Angaben zum Nutzer oder Rechner.

| Nachricht | Zweck | Felder und Antwort |
|---|---|---|
| `check_update` | vergleicht die installierte Version mit dem neuesten Release | `manual` (optional, `true` oder `false`, Standard `false`). Antwort: `checked` (die Prüfung hat ein Ergebnis), `current`, `latest` (Zahl ohne `v`, sonst `null`), `newer`, `url` (Release-Seite, nur wenn `newer`, sonst `null`), `dismissed` (`true`, wenn der Nutzer genau diese Version übersprungen hat) |
| `dismiss_update` | merkt sich, dass der Nutzer diese Version überspringt | `version` (`0.16.0` oder `v0.16.0`; sonst `invalid_request`). Antwort: `dismissed: true`, `version` (ohne `v`) |

**Regeln:**
- Ohne `manual` und bei `check_updates = false` in den Einstellungen geht keine Anfrage hinaus; die Antwort ist `checked: false`. Mit `manual: true` (Knopf „Jetzt prüfen“) wird der Schalter ignoriert.
- Jeder Zweifel ergibt `checked: false`, **nie** einen Fehler: kein Netz, Zeitüberschreitung, Antwort nicht lesbar, Tag keine Zahl der Form `x.y.z` (auch `v1.0.0-rc1` nicht), Entwurf oder Vorabversion, oder die installierte Version ist nicht vergleichbar (zum Beispiel `null` oder `0.15.0.dev1`). Die App zeigt bei automatischem Lauf dann nichts; bei „Jetzt prüfen“ sagt sie, dass die Prüfung nicht möglich war.
- Versionen werden als Zahlen verglichen, nicht als Text (`0.100.0` ist neuer als `0.20.0`).
- Der Link `url` entsteht in Rib aus dem Tag (`https://github.com/<Besitzer>/<Repository>/releases/tag/v<Version>`); eine Adresse aus der GitHub-Antwort wird nie verwendet.
- Übersprungen wird nur die genannte Version (`dismissed_update` in `state.yaml`); eine noch neuere Version meldet sich wieder.
- Es entstehen keine neuen Fehlercodes.

### 5.18 Teile und Add-ons nachrüsten: Vorschau (seit 0.17.0, Refit Stufe 3)

Ziel: Ein bestehendes Projekt bekommt Teile (`frontend`, `desktop`), Python-Add-ons (`api`, `mcp_server`), Frontend-Add-ons (`react_router` bzw. `vue_router`, `tailwind`, `tanstack_query`, `playwright`) und die Optionen `ci`, `dockerfile`, `agents_md`, `dependabot`, `precommit` und (seit 0.19.0) `postgres`. Die Anfragen aus 5.7 bis 5.9 bleiben unverändert bestehen. Rib löscht nie Nutzerdaten, arbeitet nur auf einem sauberen Git-Baum und auf einem eigenen Branch (`rib-refit`). Anders als bei 5.8 gibt es **kein** `without_git`: ohne Git-Repo ist die Anfrage `blocked` (`not_a_repo`).

| Nachricht | Zweck | Felder und Antwort |
|---|---|---|
| `project_retrofit_preview` | zeigen, was sich ändern würde; **schreibt nichts** | `path` (aus `list_projects`, Manifest `ok`), `changes` (Objekt, optional): `options` (Liste), `ecosystems` (Liste mit `frontend`, `desktop`), `addons` (Liste), `frontend_addons` (Liste), `frontend_framework` (`react`, `vue` oder `svelte`; nötig, wenn `frontend` neu dazukommt), `desktop_identifier` (Kennung, nötig, wenn `desktop` neu dazukommt). Antwort siehe unten. Ohne `changes` sind nur `available`, `defaults`, `git` und `blocked` gefüllt |

**Antwortfelder:**

| Feld | Inhalt |
|---|---|
| `available` | was das Projekt noch nicht hat, gruppiert: `options` (in der Reihenfolge `ci`, `dockerfile`, `agents_md`, `dependabot`, `precommit`, `postgres`, `sqlite`; `precommit` nur bei einem Projekt mit Python, `postgres` und `sqlite` nur bei einem Projekt mit Backend), `ecosystems`, `addons`, `frontend_addons` |
| `defaults` | `frontend_framework`, `desktop_identifier` (Vorschläge für die Eingabefelder) und `existing_frontend_framework` (das Framework, falls das Projekt schon ein Frontend hat, sonst `null`) |
| `changes` | die geprüften Änderungen, wie Rib sie versteht |
| `would_add` | Pfade neuer Dateien |
| `would_replace` | Pfade vorhandener Dateien, die durch die neue Fassung ersetzt würden |
| `would_merge` | Pfade, in die Rib nur fehlende Zeilen einträgt (`.gitignore`) |
| `by_choice` | dieselben Dateien, aufgeteilt nach den Wünschen: Liste von `{kind, id, would_add, would_replace, would_merge, by_hand, skipped}` (`kind`: `part`, `addon`, `frontend_addon` oder `option`; `id` wie in `changes`), in der Reihenfolge Teile, Add-ons, Frontend-Add-ons, Optionen. Eine Datei steht bei dem Wunsch, der sie neu entstehen lässt (oder auf eine andere Art behandelt werden lässt); eine, die auch ohne ihn da wäre und nur anders aussieht, steht bei den Wünschen, die sie verändern. Braucht sie mehr als ein Wunsch, steht sie bei jedem. Bei nur einem Wunsch gehören ihm alle Dateien. Ohne Wünsche: `[]` |
| `shared` | die Dateien, die kein Wunsch allein erklärt: `{would_add, would_replace, would_merge, by_hand, skipped}`, sonst leer. `would_add`, `would_replace` und `would_merge` der Antwort sind die Vereinigung aus `by_choice` und `shared` |
| `scripts` | neue Zeilen in `[project.scripts]` der `pyproject.toml` |
| `by_hand` | Liste von `{path, reason, patch, truncated}`: Dateien, die Rib **nicht** selbst ändert; `patch` ist ein Unterschied im Standardformat (höchstens 4000 Zeichen, sonst `truncated: true`) |
| `skipped` | Pfade, die Rib bewusst nicht anfasst |
| `installs` | geplante Paketaufrufe: `{tool: "uv", packages: [...]}`, `{tool: "npm", folder}`, bei Rust `{tool: "cargo", packages: [...]}` und (seit 0.19.0) bei Go `{tool: "go", packages: [...]}` (`go get`, danach `go mod download`) (ob ein Paket als Entwicklungspaket installiert wird, entscheidet Rib beim Ausführen) |
| `tools` | Werkzeugprüfung wie auf der Bestätigungsseite (5.3): Einträge mit `status` `ok`, `warning` oder `error` und `key` (zum Beispiel `frontend.node_missing`) |
| `git` | `is_repo`, `branch`, `detached`, `dirty` |
| `blocked` | `null` oder Grund; bei `in_the_way` und `tools_missing` zusätzlich `blocked_details` |
| `branch` | Name des Branches, den Rib anlegen würde, oder `null` |
| `checks` | Namen der Prüfungen, die danach laufen |

**So rechnet die Engine:** Sie rendert das Projekt zweimal aus der heutigen Vorlage: A (so, wie es heute ist, aus dem Manifest) und B (mit den Änderungen). **Nur Dateien, in denen A und B sich unterscheiden, werden berührt:**

- Gibt es die Datei nur in B: anlegen, wenn der Weg frei ist. Liegt bei einem neuen Teil irgendetwas im Weg, ist die Anfrage `blocked` mit `in_the_way`.
- Gibt es sie in A und B, und die Projektdatei ist **byte-gleich zu A** (Zeilenenden normalisiert): durch B ersetzen (`would_replace`). Ist die Projektdatei anders als A, bleibt sie unverändert und steht in `by_hand` mit `reason` = `differs` und einem `patch` von A nach B.
- `.gitignore`: nur die Zeilen aus B, die fehlen, werden angehängt (`would_merge`).
- `pyproject.toml`: neue Zeilen für `[project.scripts]` werden nur eingefügt, wenn die Kopfzeile genau einmal vorkommt und der Rest der Datei in A und B gleich ist; sonst `by_hand` mit `reason` = `scripts`. Neue Pakete kommen über `uv add` (`uv add --dev` für Entwicklungspakete, etwa `httpx2`), nicht durch Umschreiben der Datei.
- `README.md`, `LICENSE`, `AGENTS.md`: Rib nimmt sie nie; sie stehen in `by_hand` mit `reason` = `never_taken` und einem `patch`.
- Eine nicht lesbare Datei steht in `by_hand` mit `reason` = `unreadable`.
- `package.json` ist eine gewöhnliche gerenderte Datei und folgt denselben Regeln; wird sie angelegt oder ersetzt, läuft danach `npm install` im Frontend-Ordner.

Das Frontend liegt in `frontend/`, wenn das Projekt auch Python hat, sonst im Projektordner selbst.

**`blocked` und `refit_blocked` (`details.reason`):**

| `reason` | Bedeutung |
|---|---|
| `not_a_repo`, `dirty`, `detached`, `git_unknown`, `branch_taken` | wie in 5.8 |
| `nothing_to_change` | die Änderungen würden keine Datei berühren |
| `already_enabled` | Option, Teil oder Add-on ist schon da |
| `needs_move` | nicht unterstützt: Python zu einem reinen Frontend-Projekt (der Ordner müsste umgebaut werden); dazu: Framework wechseln, Teile oder Add-ons entfernen |
| `desktop_needs_frontend` | `desktop` setzt ein Frontend voraus (vorhanden oder in derselben Anfrage) |
| `addon_needs_python` | ein Python-Add-on braucht den Teil Python |
| `option_needs_backend` | `postgres` oder `sqlite` braucht ein Backend |
| `addon_needs_node`, `addon_needs_rust`, `addon_needs_go`, `addon_needs_java`, `addon_needs_kotlin` | ein Baustein braucht diese Backend-Sprache |
| `addon_needs_frontend` | ein Frontend-Add-on braucht ein Frontend (oder passt nicht zum Framework) |
| `in_the_way` | bei einem neuen Teil liegt eine Datei oder ein Ordner im Weg (`blocked_details`: Pfade) |
| `tools_missing` | ein nötiges Werkzeug fehlt: Node für Frontend und Frontend-Add-ons, Rust und Systemwerkzeuge für `desktop`; `blocked_details` nennt die Einträge aus `tools` mit `status` `error` |

**`precommit`** gibt es für jede Sprache (seit 0.23.0). Mit Python entsteht `.pre-commit-config.yaml`, das Paket `pre-commit` wird als Entwicklungspaket installiert (`installs` nennt es; es kommt **nicht** in `catalog_packages` des Manifests). Ohne Python entstehen `.githooks/pre-commit`, `.githooks/pre-push` und `.githooks/.gitattributes` (Unix-Zeilenenden), ohne Paket. Danach richtet Rib die Hooks ein (Abschnitt 5.19). `dependabot` legt nur `.github/dependabot.yml` an. Beide folgen sonst den Regeln oben.

Unbekannte Namen, eine leere `changes` und eine ungültige Kennung ergeben `invalid_request`. Fehlen Framework oder Kennung bei einem neuen Teil, gelten die Werte aus `defaults`.

#### 5.18.1 Einzelne Pakete nachrüsten (seit 0.23.0)

`changes` kennt vier weitere Listen, mit denselben Namen wie im Entwurf: `catalog_packages` und `extra_packages` (Backend des Projekts), `frontend_catalog_packages` und `frontend_extra_packages` (Frontend). Sie gelten allein oder zusammen mit den anderen Änderungen; höchstens 50 Katalog-IDs und 20 eigene Namen je Liste (wie beim Erzeugen; das Manifest behält die neuesten 20 eigenen).

- **Nur für vorhandene Teile.** Der Einfachheit halber gibt es Pakete nur für Teile, die das Projekt **schon hat**: ohne Backend `option_needs_backend`, ohne Frontend `addon_needs_frontend`, auch wenn dieselbe Anfrage das Frontend erst hinzufügt. Dessen Pakete folgen in einem zweiten Durchgang.
- **Nur hinzufügen.** Rib entfernt und aktualisiert nichts. Die Vorschau nennt in `present_packages` (`{backend: [IDs], frontend: [IDs]}`, auch ohne `changes`) die Katalogpakete, die das Projekt selbst angibt; die App zeigt sie als „schon da“. Wird ein vorhandenes Paket gewählt: `already_enabled` mit `packages`.
- **Eigene Namen werden schon in der Vorschau geprüft** (Python mit `uv pip compile`, sonst wie auf der Bestätigungsseite): unbekannt ist `blocked` = `package_not_found` mit `blocked_details` `{packages, suggestions}`. Ohne Netz oder Programm blockiert nichts. Ein Frontend-Paket für ein anderes Framework ist nur eine Warnung in `tools` (`packages.wrong_framework`). Ungültige, doppelte oder fremde IDs und Namen: `invalid_request` mit `field`.
- **Installieren:** `uv add` (`--dev` für Entwicklungspakete), `npm install` (`--save-dev`, fehlende `@types/...` wie beim Erzeugen), `cargo add` mit den `features` des Katalogs, `go get` und `go mod download`. Java und Kotlin: Rib trägt die Zeilen in den Block `dependencies {` von `build.gradle.kts` ein (`would_merge`) und baut mit `gradlew classes testClasses`; fehlt der Block, stehen sie unter `by_hand` mit `reason` = `packages`, `patch` enthält die Zeilen. Scheitert das Installieren, wird alles zurückgenommen.
- `installs`: bei `npm` mit `packages`, wenn Pakete gewählt sind; neu `{tool: "gradle", packages: [...]}`.
- Das Manifest merkt sich die Pakete wie beim Erzeugen. `package.json`, `Cargo.toml` und `build.gradle.kts` gelten danach als geändert, ein Aktualisieren ersetzt sie nicht.

#### 5.18.2 Lizenz nachrüsten (seit 0.24.0)

`changes.license` ist `MIT`, `Apache-2.0` oder `GPL-3.0`. `available.licenses` nennt die drei, solange das Manifest keine Lizenz führt und im Projektordner keine Datei liegt, deren Name mit `LICENSE`, `LICENCE`, `COPYING` oder `UNLICENSE` beginnt; sonst ist die Liste leer und die Wahl `already_enabled`. Rib legt `LICENSE` an (bei MIT mit Jahr und Git-Benutzername; ohne Namen Warnung `license.no_holder`), trägt bei Python `license = "..."` unter `[project]` ein, wenn dort noch keine steht, und merkt sich die Wahl im Manifest. Die README bleibt unberührt. `project_github_preview` nennt seit 0.24.0 `has_license`; die App weist beim Veröffentlichen als öffentlich darauf hin, wenn keine da ist.

### 5.19 Teile und Add-ons nachrüsten: Ausführen (seit 0.17.0)

| Nachricht | Zweck | Felder und Antwort |
|---|---|---|
| `retrofit_project` | nachrüsten (streamend wie `generate`) | `path`, `changes` (wie in 5.18, nicht leer), `run_checks` (bool, Standard `true`). Antwort: `branch`, `previous_branch`, `added`, `replaced`, `merged`, `scripts`, `by_hand` (wie in 5.18), `skipped`, `installed` (Namen der Werkzeuge, die Pakete installiert haben: `uv`, `npm`, `cargo`, `go`), `hooks` (`null`, außer bei `precommit`: `installed` oder `failed`), `hooks_command` (Text oder `null`), `checks` (`{name, ok}`, dazu `inconclusive: true` oder `skipped: "by_hand"`, siehe unten) |

**Ablauf** (Fortschritt und Ausgabe wie in Abschnitt 6): `check_state` (Git-Stand, Werkzeuge, Weg frei), `create_branch` (`git switch -c rib-refit`, bei Kollision `-2` bis `-9`), `write_files` (anlegen, ersetzen, zusammenführen, Zeilen in `[project.scripts]`), `install_packages` (`uv add`, `npm install`; entfällt, wenn nichts zu installieren ist), `write_manifest` (atomar; Teile, Add-ons und Optionen werden eingetragen, die berührten Dateien mit Prüfsumme), `run_checks`. Danach liefert `project_template_diff` für die berührten Dateien keine Unterschiede.

**Hooks (nur bei `precommit`):** Sie prüfen nur und ändern keine Dateien (Ausnahme: die Ruff-Formatierung bei Python). Beim Commit: Lint oder Format (`npm run lint`, `cargo fmt --check`, `gofmt -l` und `go vet`, `gradlew spotlessCheck`); vor dem Push: Typprüfung, Clippy und Tests (`npm run typecheck`, `tsc -b`, `npm test`, `cargo clippy`, `cargo test`, `go test`, `gradlew check`). Ein Frontend neben dem Backend wird mitgeprüft.

Mit Python läuft nach `uv add --dev pre-commit` `uv run pre-commit install --allow-missing-config --hook-type pre-commit --hook-type pre-push`, ohne Python `git config core.hooksPath .githooks`. Ohne Python setzt Rib den Wert **nicht**, wenn das Repository schon eigene Hooks hat (`core.hooksPath` aus irgendeiner Git-Konfiguration oder Dateien in `.git/hooks`), denn die wären danach abgeschaltet. Scheitert das Einschalten oder unterbleibt es, ist das **kein** Grund zum Rollback: `hooks` ist `failed`, `hooks_command` nennt den Befehl zum Selbstausführen (bei `hooks` `null` ebenfalls `null`). Ein Rollback nimmt neu angelegte Hook-Dateien und den gesetzten Wert wieder weg. Die Skripte bekommen das Ausführrecht; beim Erzeugen trägt Rib es auch in Git ein. Beim Nachrüsten geschieht das dort, wo Git das Ausführrecht der Dateien nicht sieht (`core.filemode` ist `false`, Windows): Rib merkt die neuen Skripte dann mit Ausführrecht vor (`git add --chmod=+x`), erst nachdem nichts mehr zurückgenommen werden kann. Nach dem Klonen muss man die Hooks einmal selbst einschalten (README des Projekts, Befehl `hooks` in „Befehle“).

**Prüfungen:** Python: `uv run pytest -q`, `uv run ruff check .`, `uv run ty check`; Frontend im Frontend-Ordner: `npm run lint`, `npm test`, `npm run build`; bei `desktop` zusätzlich `cargo check` im Ordner `src-tauri` (in einem temporären Zielordner). **Eine fehlgeschlagene Prüfung macht die Antwort nicht zum Fehler und löst keinen Rollback aus.** Stehen in `by_hand` Dateien mit einem anderen `reason` als `never_taken`, sind die Ergebnisse nicht aussagekräftig: jeder Eintrag in `checks` trägt `inconclusive: true`. Ist `package.json` in `by_hand`, werden die Frontend-Prüfungen nicht ausgeführt; sie stehen mit `skipped: "by_hand"` in `checks`.

**Rollback:** Schlägt `create_branch`, `write_files`, `install_packages` oder `write_manifest` fehl, nimmt Rib zurück, was diese Anfrage gemacht hat: neue Dateien, ersetzte und zusammengeführte Dateien (aus gesicherten Bytes), `pyproject.toml`, `uv.lock`, `package.json` und `package-lock.json` (vor den Installationen gesichert), Ordner, die Rib angelegt hat (zum Beispiel ein neues `frontend/` samt `node_modules`), das alte Manifest und den Branch (`git switch` zurück, `git branch -d`). `.venv` und `node_modules` in schon vorhandenen Ordnern bleiben liegen (Git ignoriert sie); die Vorschau weist darauf hin. Die Antwort ist `step_failed` mit `details.step` und `details.rolled_back`.

**Sicherheit (verbindlich):** Es werden nur Dateien aus der mitgelieferten Vorlage geschrieben. Ein Link auf dem Weg wird nie verfolgt. Antworten enthalten Pfade, Namen und Zahlen, keine Dateiinhalte (außer dem `patch` der Vorschau) und nie die GitHub-Adresse. Rib speichert und fragt keine Zugangsdaten.

**Für die App:** Die Maske „Nachrüsten“ wählt Optionen, Teile und Add-ons und fragt bei neuem Frontend das Framework und bei neuem Desktop die Kennung ab (Vorschläge aus `defaults`). Die Vorschau muss vor dem Ausführen ausdrücklich bestätigt werden; Einträge in `tools` mit `error` und jedes `blocked` sperren den Knopf. `by_hand` wird mit den Patches angezeigt, damit die Nutzerin oder der Nutzer sie selbst übernehmen kann. Danach den Git-Stand der Karte neu laden.

### 5.20 Projekt prüfen (seit 0.17.0)

| Nachricht | Zweck | Felder und Antwort |
|---|---|---|
| `check_project` | die Prüfungen eines Projekts laufen lassen (streamend wie `generate`); **ändert nichts** | `path` (aus `list_projects`, Manifest `ok`). Antwort: `checks` (Liste von `{name, ok}` in der Reihenfolge der Ausführung) und `all_ok` (`true`, wenn jede Prüfung `ok` ist; ohne Prüfungen ebenfalls `true`) |

Es entsteht kein Branch, es wird keine Datei und kein Paket angefasst, und es gibt keinen Rollback. Git wird nicht gebraucht. **Eine fehlgeschlagene Prüfung ist ein Ergebnis, kein Fehler** (`ok: false` in `checks`); ein fehlendes Programm zählt als fehlgeschlagene Prüfung, die Ausgabe nennt es. Alle Prüfungen laufen, auch wenn eine früher scheitert. Fehler gibt es nur für die Anfrage selbst: `project_not_found`, `not_a_rib_project`.

Die Prüfungen sind dieselben wie nach dem Nachrüsten (5.19): Python `uv run pytest -q`, `uv run ruff check .`, `uv run ty check` (Namen `pytest`, `ruff`, `ty`); Frontend im Frontend-Ordner `npm run lint`, `npm test`, `npm run build` (`lint`, `test`, `build`); bei `desktop` zusätzlich `cargo check` im Ordner `src-tauri` (`cargo`, mit dem eigenen Zielordner des Projekts). Schritte: `check_state`, `run_checks`; jede Ausgabezeile kommt als Ereignis `output` mit `step` = `run_checks`, jedem Befehl geht eine Zeile `$ <Befehl>` voraus.

Grenze: Die Prüfungen finden Syntax-, Stil-, Import- und Typfehler und das, was die Tests abdecken. Logikfehler ohne Test finden sie nicht. **Für die App:** Eintrag „Projekt prüfen“ im Menü „Aktionen“ der Karte, Konsole mit der Ausgabe, am Ende pro Prüfung grün oder rot.

### 5.21 Pull Request (seit 0.17.0)

Nach einem Push auf einen Branch, der nicht der Standard-Branch ist. Rib schlägt vor, die Nutzerin oder der Nutzer bestätigt; der Pull Request selbst führt nichts zusammen (lokal übernehmen: Abschnitt 5.23).

| Nachricht | Zweck | Felder und Antwort |
|---|---|---|
| `project_pr_preview` | Vorschlag und Hindernisse; **schreibt nichts, kein Netz** | `path`. Antwort: `branch`, `base` (Standard-Branch laut `origin/HEAD`, sonst `null`), `title` (Vorschlag: Betreff des letzten Commits, höchstens 256 Zeichen), `blocked` (`null` oder Grund) |
| `create_pull_request` | `gh pr create` (streamend; Schritte `check_state`, `create_pr`) | `path`, `title` (eine Zeile, 1 bis 256 Zeichen), `body` (optional, höchstens 5000 Zeichen), `draft` (bool, Standard `false`). Antwort: `url` (nur eine saubere Adresse `https://github.com/<Konto>/<Repo>/pull/<Nummer>`, sonst `null`), `branch`, `base` |

**`blocked` und `publish_blocked` (`details.reason`):** `not_a_repo`, `git_unreadable`, `detached`, `no_remote` (wie in 5.12), dazu `default_branch` (der aktuelle Branch ist der Standard-Branch), `not_github` (`origin` ist kein GitHub-Remote), `not_pushed` (der Branch hat keinen Upstream oder noch nicht gepushte Commits), `nothing_to_compare` (der Branch hat keine Commits gegenüber dem Standard-Branch), `gh_missing`, `gh_not_logged_in`. Gibt es schon einen offenen Pull Request, kommt `pr_exists`; scheitert `gh` anders, `step_failed`. Titel und Text gehen nur über die Befehlszeile an `gh`; Rib speichert nichts davon und zeigt nie die Remote-Adresse.

**Für die App:** Nach erfolgreichem Push (5.12) auf einem Branch außer dem Standard-Branch bietet die App „Pull Request erstellen“ an: Vorschau mit Titel (änderbar), Branch und `base`, ausdrückliche Bestätigung, danach der Link zum Pull Request.

### 5.22 Als Setup speichern (seit 0.17.0)

| Nachricht | Zweck | Felder und Antwort |
|---|---|---|
| `save_project_as_recipe` | die Ausstattung eines Projekts als Rezept („Setup“) speichern; **ändert nichts im Projekt** | `path` (aus `list_projects`, Manifest `ok`), `name`, `description` (optional). Antwort wie `save_recipe`: `recipe_id`, `revision` |

Das Rezept enthält nur das, was `project_as_draft` (5.6) aus dem Manifest macht und was ein Rezept überhaupt speichert (Abschnitt 1.3): `ecosystems`, `template_options`, `catalog_packages`, `folders`; nie Name, Texte, Pfade oder GitHub-Angaben, auch keine Zusatzpakete. Fehler wie bei `save_recipe` (`recipe_exists`, `invalid_text`) und bei `project_as_draft`.

### 5.23 In den Standard-Branch übernehmen (seit 0.18.0)

Was auf einem eigenen Branch liegt (zum Beispiel `rib-refit`), kommt auf diesem Rechner nach `main`. Nur als Vorspulen (fast-forward): kein Merge-Commit, keine Konflikte. Es wird nichts gepusht, und es geht kein Commit verloren.

| Nachricht | Zweck | Felder und Antwort |
|---|---|---|
| `project_merge_preview` | Vorschlag und Hindernisse; **schreibt nichts, kein Netz** | `path`. Antwort: `branch`, `detached`, `target` (Standard-Branch als lokaler Branch, sonst `null`), `commits` (Anzahl, die dazukäme), `has_remote`, `removes_branches` (Branches von Rib, die dabei entfernt werden), `blocked` (`null` oder Grund) |
| `merge_into_default` | `git fetch . <branch>:<target>` (nur Vorspulen), dann `git switch <target>`; an den Dateien im Ordner ändert sich nichts (streamend; Schritte `check_state`, `merge`) | `path`. Antwort: `branch`, `target`, `merged` (Anzahl), `has_remote`, `removed_branches`, `kept_branches` (Entfernen gescheitert; nur ein Hinweis). Danach ist `target` der aktuelle Branch |

**`blocked` und `publish_blocked` (`details.reason`), in dieser Reihenfolge:** `not_a_repo`, `detached`, `git_unreadable`, `operation_in_progress`, `no_default_branch`, `default_branch` (schon dort), `uncommitted_changes` (erst committen), `nothing_to_merge`, `diverged` (der lokale Standard-Branch oder der bekannte Stand `origin/<target>` hat Commits, die dem Branch fehlen; dann bleibt der Pull Request). Scheitert Git, kommt `step_failed` und der bisherige Branch bleibt ausgecheckt.

**Branches von Rib** sind `rib-refit` und `rib-refit-<n>`; andere Namen fasst Rib nie an. Entfernt oder neu verwendet wird ein Name nur, wenn alle seine Commits auch im Vergleichs-Branch liegen.

- **Lokal:** `merge_into_default` entfernt nach dem Übernehmen alle Branches von Rib, die vollständig im Standard-Branch liegen.
- **Auf `origin`:** Wird der Standard-Branch gepusht, entfernt Rib dort dessen vollständig enthaltene Branches. `project_push_preview` nennt sie vorher in `removes_remote_branches` (die App zeigt sie vor der Bestätigung); `push_project` antwortet mit `removed_remote_branches` und `kept_remote_branches`. Ein Branch, der inzwischen weitergewandert ist, bleibt stehen. Ein gescheitertes Entfernen macht den Push nicht zum Fehler.
- **`main` zuerst:** Hat `origin` noch gar nichts und wird ein anderer Branch gepusht, schickt Rib vorher `main`, damit GitHub ihn als Standard-Branch nimmt. Ist auf GitHub schon ein übernommener Branch von Rib der Standard-Branch, stellt Rib ihn beim Entfernen mit `gh repo edit --default-branch` auf den gepushten Branch um.
- **Beim Nachrüsten und Aktualisieren** nimmt Rib den ersten Namen, den es nicht gibt oder dessen Commits schon im aktuellen Branch liegen (auch nach einem auf GitHub zusammengeführten Pull Request).
- **Grenze:** Nach „Squash“ oder „Rebase“ auf GitHub sind es andere Commits; dann bleibt der alte Branch stehen.

**Für die App:** angeboten, wenn `is_default_branch` (5.6) `false` ist; immer mit ausdrücklicher Bestätigung. Nach Erfolg bietet die App bei `has_remote` das vorhandene Pushen (5.12) an.

### 5.24 Arbeitsstände (seit 0.18.0)

Die Übersicht über die lokalen Branches eines Projekts. Die Engine sagt je Zeile, welche Knöpfe es gibt (`actions`); die App zeigt genau diese.

| Nachricht | Zweck | Felder und Antwort |
|---|---|---|
| `list_branches` | Übersicht; **schreibt nichts, kein Netz** | `path`. Antwort: `current`, `detached`, `main` (lokaler Standard-Branch oder `null`), `dirty`, `has_remote`, `github_url`, `more` (nicht gezeigte Branches über 30), `blocked` (`null`, `not_a_repo`, `git_unreadable`), `branches` |
| `switch_branch` | `git switch`; nur ohne offene Änderungen | `path`, `branch`. Antwort: `branch`. `publish_blocked`: `not_a_repo`, `unknown_branch`, `operation_in_progress`, `git_unreadable`, `uncommitted_changes` |
| `cleanup_branch` | entfernt einen Branch von Rib, der schon ganz im Standard-Branch liegt und nicht ausgecheckt ist | `path`, `branch`. Antwort: `removed`. `publish_blocked`: `not_a_repo`, `unknown_branch`, `not_ribs_branch`, `no_default_branch`, `not_merged` |

`project_merge_preview` und `merge_into_default` nehmen dazu optional `branch` (sonst der aktuelle); neuer Grund `unknown_branch`.

**Je Branch:** `name`, `current`, `is_main`, `by_rib`, `state`, `inside`, `ahead` (Commits, die dem Standard-Branch fehlen), `commits` (höchstens 3, neueste zuerst, `date` ISO 8601 und `subject`; beim Standard-Branch seine letzten), `uncommitted`, `unpushed` (`null` ohne Remote), `actions`. Reihenfolge: Standard-Branch, aktueller, übrige nach Name.

| `state` | Bedeutung |
|---|---|
| `main` | der Standard-Branch |
| `ahead` | hat Neues und lässt sich übernehmen |
| `inside` | steckt in dem Branch `inside` mit drin; dort übernehmen |
| `merged` | alles liegt schon im Standard-Branch |
| `diverged` | der Standard-Branch hat Commits, die hier fehlen |
| `no_main` | es gibt keinen Standard-Branch |

| `actions` | wann | die App ruft |
|---|---|---|
| `commit` | aktueller Branch mit offenen Änderungen | 5.11 |
| `merge` | `ahead`, nichts offen | 5.23 mit `branch` |
| `push` | aktueller Branch, etwas nicht hochgeladen (auf GitHub wird nicht nachgefragt) | 5.12 |
| `pull_request` | aktueller Branch, `diverged`, GitHub, alles hochgeladen | 5.21 |
| `switch` | anderer Branch, nichts offen | `switch_branch` |
| `cleanup` | anderer Branch von Rib, `merged` | `cleanup_branch` |

**Commit-Vorschlag (5.11):** Ist `.rib/manifest.json` unter den Änderungen, nennt `suggested_message`, was dazugekommen ist (zum Beispiel `Add API service (Hono)`), sonst wie bisher.

## 6. Schrittliste

Zu Beginn eines Laufs schickt die Engine ein `progress`-Ereignis mit der Liste `steps`: die Namen der Schritte, die in diesem Lauf wirklich laufen (übersprungene optionale Schritte stehen mit `skipped`). Die Schrittanzeige im Frontend baut daraus ihre Stufen.

Die Liste `steps` enthält immer alle dreizehn Schritte in fester Reihenfolge, jeder mit `status`: `pending` (läuft noch), `skipped` (in diesem Lauf nicht vorgesehen) oder `done` (bei `resume`: schon erledigt). Danach folgen je Schritt `progress`-Ereignisse mit `started`, `done` oder `failed` und dazwischen `output`-Zeilen. Der Lauf endet mit genau einem `result`.

Die Ereignisse kommen, während die Engine arbeitet, nicht gesammelt am Ende. `output` mit `stream: "stderr"` ist nicht automatisch ein Fehler: `uv` schreibt seine normale Fortschrittsausgabe dorthin. Das Frontend färbt `stderr` deshalb nicht rot. Ein Fehler zeigt sich an `progress` mit `failed` und am `result`.

## 7. Fehlercodes

| Code | Bedeutung |
|---|---|
| `invalid_draft` | Schema- oder Regelverstoß, `details` nennt Feld und Grund |
| `invalid_text` | Text zu lang oder enthält ein Zugangsdaten-Muster |
| `invalid_request` | Zeile kein gültiges JSON, falsche Version `v`, fehlende `id`, unbekannter oder fehlerhafter `type`, zu lange Zeile (über 1 MB) |
| `not_available` | Nachricht gehört zum Vertrag, die Engine kann sie noch nicht (Übergangswert) |
| `invalid_settings` | Einstellungen ungültig oder `local.yaml` nicht lesbar, `details` nennt Feld und Grund |
| `invalid_name` | Projektname ergibt keinen gültigen Slug |
| `reserved_name` | reservierter Paketname |
| `unknown_package` | ID nicht im Katalog |
| `unknown_preset` | Rezept nicht gefunden oder nicht mehr zum Schema passend |
| `recipe_not_found` | `recipe_id` gibt es nicht |
| `recipe_exists` | ein Rezept mit dieser ID gibt es schon (auch eingebaute) |
| `recipe_same_settings` | ein eigenes Rezept mit genau dieser Ausstattung gibt es schon (`details`: `recipe_id`, `name` des vorhandenen) |
| `recipe_built_in` | eingebaute Rezepte lassen sich nicht ändern oder löschen |
| `client_unknown` | `client_id` gibt es nicht |
| `client_not_found` | das Chat-Programm ist auf diesem Rechner nicht zu finden |
| `client_config_invalid` | Einstellungsdatei ist kein gültiges JSON oder hat eine unerwartete Form, wird nicht angefasst |
| `client_write_failed` | Einstellungsdatei oder Kopie konnte nicht geschrieben werden |
| `client_command_failed` | der eigene Befehl des Programms (`claude mcp ...`) ist fehlgeschlagen, `details.output` nennt die letzten Zeilen |
| `draft_not_found` | Entwurf unbekannt oder abgelaufen |
| `draft_locked` | Entwurf nicht mehr änderbar |
| `revision_conflict` | `base_revision` veraltet, `current_draft` liegt bei |
| `target_exists` | Zielordner belegt, wird nie überschrieben |
| `target_outside_root` | Zielpfad liegt außerhalb der Projektwurzel |
| `target_unusable` | Zielpfad lässt sich nicht anlegen: ein Teil ist eine Datei (`parent_is_file`) oder ein Ordnername ist länger als 255 Zeichen (`name_too_long`) |
| `git_identity_missing` | `user.name` oder `user.email` fehlt |
| `gh_not_authenticated` | `gh` nicht angemeldet |
| `docker_push_denied` | die Registry hat den Upload abgelehnt (Ausgabe enthält `denied`, `unauthorized`, `insufficient_scope` oder `authentication required`): Anmeldung (Docker Desktop oder `docker login`) oder Hub-Benutzername prüfen. Der Lauf bleibt fortsetzbar (`image_push_pending`), `details` wie bei `step_failed` |
| `node_unavailable` | `frontend` gewünscht, aber Node oder npm fehlt oder Node ist zu alt (`details.item` ist `frontend`; der Text nennt Version und Mindestversion) |
| `desktop_unavailable` | `desktop` gewünscht, aber Rust fehlt oder ist zu alt, oder Systemwerkzeuge fehlen (`details.item` ist `desktop`; der Text nennt, was fehlt) |
| `docker_not_running` | ein Docker-Image gewünscht (`docker_build` oder `docker_push`), aber Docker läuft nicht oder fehlt |
| `remote_unlink_failed` | `git remote remove origin` ist gescheitert, der Ordner bleibt unverändert (Abschnitt 5.14) |
| `repo_name_taken` | GitHub-Name schon vergeben (auch bei `create_github_repo`, Abschnitt 5.13) |
| `pr_exists` | für diesen Branch gibt es schon einen offenen Pull Request (`create_pull_request`, Abschnitt 5.21) |
| `license_required` | öffentlich ohne Lizenz |
| `step_failed` | ein Schritt ist fehlgeschlagen, `details` hat `step` und Ausgabe |
| `resume_not_possible` | nichts fortzusetzen |
| `project_not_found` | `path` steht nicht in der aktuellen Projektliste, oder der Ordner wurde verschoben oder gelöscht (Abschnitt 5.6) |
| `delete_blocked` | `delete_project` darf diesen Ordner nicht verschieben; `details.reason` und `details.path` (Abschnitt 5.16) |
| `name_mismatch` | `confirm_name` entspricht dem Ordnernamen nicht (Abschnitt 5.16) |
| `trash_failed` | der Papierkorb hat den Ordner nicht aufgenommen; nichts wurde verändert, `details.reason` nennt den Grund (Abschnitt 5.16) |
| `trash_uncertain` | der Papierkorb meldete einen Fehler, der Ordner ist aber weg (Abschnitt 5.16) |
| `not_a_rib_project` | kein lesbares Manifest für diese Anfrage; `details.reason` nennt den Grund (Abschnitt 5.6) |
| `project_already_listed` | das Projekt steht schon in der Liste (Abschnitt 5.6) |
| `diff_not_possible` | der Vergleich mit der Vorlage ist nicht möglich; `details.reason` ist `options_not_supported` (mit `dropped`), `render_failed` oder `template_missing` (Abschnitt 5.7) |
| `refit_blocked` | Nachrüsten oder Übernehmen ist gerade nicht möglich; `details.reason` nennt den Grund, `details.options` bei `already_enabled` (Abschnitte 5.8 und 5.9; `nothing_to_update` nur bei 5.9) |
| `file_changed` | `update_from_template`: eine Datei hat sich seit der Vorschau geändert (`details.path`); es wurde nichts übernommen, `details.rolled_back` sagt, ob alles zurückgenommen werden konnte (Abschnitt 5.9) |
| `publish_blocked` | Commit, Push oder Anlegen des Repos ist gerade nicht möglich; `details.reason` nennt den Grund (Abschnitte 5.11 bis 5.13); bei `push_docker_project` `no_dockerfile` oder `invalid_name` (Abschnitt 5.15) |
| `commit_failed` | `commit_project`: der Commit kam nicht zustande (Hook, Signierabfrage, Zeitgrenze); nichts ist committet, Ribs Vormerkung ist zurückgenommen; `details`: `step`, `exit_code`, `timed_out`, `output` (Abschnitt 5.11) |
| `push_rejected` | `push_project`: der Remote hat neuere Commits; nichts wurde gepusht (Abschnitt 5.12) |
| `push_auth` | `push_project`: Anmeldung oder Rechte wurden nicht akzeptiert (Abschnitt 5.12) |
| `push_hook_failed` | `push_project`: ein pre-push-Hook des Projekts hat den Push gestoppt (Abschnitt 5.12) |
| `push_failed` | `push_project`: der Push klappte aus einem anderen Grund nicht oder lief in die Zeitgrenze (Abschnitt 5.12) |
| `not_removable` | `remove_project`: die Suche findet den Ordner selbst, er käme sofort wieder; er lässt sich nur ausblenden (Abschnitt 5.10) |
| `internal_error` | unerwarteter Fehler, ohne Zugangsdaten in der Meldung |

## 8. Mock-Modus

Das Frontend läuft ohne Engine gegen `docs/mock_responses.json`. Dort steht je Nachrichtentyp mindestens ein Beispiel, bei `check_draft` je eines für `ok`, `warning` und `error`, bei `generate` ein Erfolgslauf und ein Teilfehler mit `resume`. Beispiele sind Platzhalterdaten und als solche gekennzeichnet (`"_mock": true`). Im Browser schaltet `?mock=1` den Modus ein, später steuert das die Brücke.

## 9. Offene Wünsche (Frontend trägt hier ein)

- Engine: `details.reason` bei Entwurfsfehlern bekommt später einen Schlüssel, damit auch diese Texte übersetzt werden können. In v1 bleibt es englisch.
- Engine: `warnings` im Ergebnis (`generate` / `resume`) bekommen später Schlüssel wie die Bestätigungsseite, damit auch Warnungen übersetzt werden können. In v1 zeigt das Frontend die englischen Sätze unverändert an.
- Klarstellung: `python_versions` steht aktuell in `get_settings`, während `defaults.python_version` in `get_options` steht. Falls `python_versions` künftig auch direkt in `get_options` geliefert werden soll, kurz ergänzen.
- Mock-Daten: Die Szenarien `check_draft_docker_not_running` (für `docker_image.not_running`), `check_draft_docker_hub` und `generate_result_docker` (beide Ziele, `image_refs`, `local_image`) liegen in `docs/mock_responses.json`, damit `app/` sie nicht lokal in `mockBridge.ts` zusammenbauen muss.

## 10. Sprache (Englisch und Deutsch)

- Standard ist Englisch. Die Einstellung `language` (`en` oder `de`) liegt in `local.yaml` und kommt über `get_settings` und `save_settings`. Ein Sprachumschalter in der Kopfleiste setzt sie.
- Die Engine liefert nie übersetzte Sätze, sondern **Schlüssel**. Meldungen der Bestätigungsseite haben `key` und `params`, Fehler haben `code` (und `details`). Die App übersetzt.
- Alle Texte der Engine stehen in `src/rib/messages.json` (Abschnitte `en` und `de`, gleiche Schlüssel, gleiche Platzhalter, per Test erzwungen). Die App kopiert diese Datei in `app/` und pflegt eigene Texte für ihre Oberfläche in denselben beiden Sprachen.
- Fehler: `error.<code>` ist der Text zum Code. `message` im Fehlerobjekt ist ein englischer Rückfallwert. `details.reason` ist ebenfalls englisch und wird in v1 nicht übersetzt (siehe Abschnitt 9).
- Texte aus Engine-Daten (Katalog: `area` und `reason`, eingebaute Rezepte: `name` und `description`, `always_included`: `label` und `detail`) sind in `get_options` (Teil B) ein `LocalizedText`: ein Objekt `{ "en": "...", "de": "..." }`. Eigene Rezepte des Nutzers haben einfachen Text. Die App behandelt beides (`string | { en, de }`).
- Der MCP (Teil A) liefert dem Modell dieselben Daten nur auf Englisch als einfache Texte.
- Der Hauptknopf heißt `Generate` (Englisch) und `Projekt erzeugen` (Deutsch). Er löst sofort die Erzeugung aus, deshalb steht auf der Bestätigungsseite alles Wichtige direkt darüber.
- Nicht übersetzt werden: Paketnamen, Programmausgaben (`output`), Pfade und alles, was der Nutzer selbst schreibt (Projektname, README-Einschub, Beschreibung).

## 11. Brücke (Tauri, Rust-Seite)

Die Brücke verbindet die Oberfläche mit der Engine. Sie reicht Zeilen weiter und entscheidet nichts. Alle Regeln der Engine bleiben in der Engine. Das Frontend spricht nie direkt mit einem Prozess und kennt keinen Dateipfad der Engine.

### 11.1 Prozess

- Die Brücke startet **einen** langlebigen Kindprozess: `uv run --directory <Rib-Ordner> rib engine`. Der Rib-Ordner ist standardmäßig `~/Developer/rib`, überschreibbar mit der Umgebungsvariable `RIB_REPO`. Später ersetzt ein mitgelieferter Sidecar diesen Aufruf, die Zeilenprotokoll-Schnittstelle bleibt gleich.
- Der Befehl ist in der Brücke **fest** eingebaut. Das Frontend kann weder Programm noch Argumente angeben.
- Eine App aus dem Finder erbt nicht den PATH der Shell. Die Brücke sucht `uv` in `/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin` und `~/.cargo/bin`. Wird es nicht gefunden, meldet sie `engine_not_found` (11.4), nicht einen Absturz.
- Start beim Öffnen der App, nicht erst bei der ersten Anfrage. Die Brücke wartet nicht auf eine Begrüßung der Engine: die erste Anfrage darf sofort geschrieben werden.
- Standardausgabe der Engine wird zeilenweise gelesen, jede Zeile ist ein JSON-Objekt (Abschnitt 5.2). Die Fehlerausgabe (`stderr`) der Engine wird **nur ins Protokoll der App geschrieben** und nie in der Oberfläche gezeigt. Sie enthält höchstens den Typ eines internen Fehlers.

### 11.2 Anfragen und Ereignisse

- Befehl `engine_request(message)`: schreibt `message` als **eine** JSON-Zeile (mit `\n`) an die Engine. Eine Zeile ist höchstens 1.000.000 Byte lang (wie in der Engine). Längere Nachrichten lehnt die Brücke selbst ab (`request_too_large`), ohne etwas zu senden.
- Die Brücke prüft den Inhalt der Nachricht nicht, nur dass sie ein Objekt mit `v` und `id` ist. Die `id` vergibt das Frontend (Text, eindeutig je Anfrage, zum Beispiel ein Zähler).
- Jede Zeile der Engine wird unverändert als Ereignis `engine-event` ans Frontend gegeben. Das Frontend ordnet sie über `id` der Anfrage zu. `progress` und `output` kommen live, **genau ein** `result` oder `error` beendet eine Anfrage (Abschnitt 5.2).
- Mehrere Anfragen dürfen gleichzeitig offen sein, aber `generate` und `resume` laufen nur eine zugleich (die Engine lehnt eine zweite über den Entwurfsstatus ab). Die Brücke serialisiert nichts.

### 11.3 Ende und Neustart

- Schließt der Nutzer die App, schließt die Brücke die Standardeingabe der Engine und wartet bis zu 3 Sekunden. Danach beendet sie den Prozess. Läuft gerade eine Erzeugung, fragt das Frontend vorher nach. Wird sie trotzdem unterbrochen, bleibt der Lauf im Entwurf als fortsetzbar gespeichert (`resume`, Abschnitt 5.4).
- Stirbt die Engine von selbst, schickt die Brücke das Ereignis `engine-exited` mit `code`. Alle offenen Anfragen bekommen ein `error` mit dem Code `engine_exited` (11.4). Die Oberfläche zeigt "Engine gestoppt" mit einem Knopf zum Neustart (`engine_restart`). Die Brücke startet **nicht** von selbst neu, damit ein Absturz nicht in einer Schleife endet.

### 11.4 Fehler der Brücke

Sie haben dieselbe Form wie Fehler der Engine (`type: "error"`, `id`, `code`, `message`, `details`), kommen aber von der Brücke und stehen deshalb nicht in Abschnitt 7. Ihre Texte (EN und DE) pflegt das Frontend in den eigenen Oberflächentexten, nicht in `messages.json`, denn diese Datei gehört der Engine und ihr Test erzwingt, dass sie genau die Codes aus Abschnitt 7 enthält.

| Code | Bedeutung |
|---|---|
| `engine_not_found` | `uv` oder der Rib-Ordner nicht gefunden, `details.path` nennt den gesuchten Ort (mit `~`) |
| `engine_exited` | die Engine ist beendet, `details.exit_code` |
| `request_too_large` | die Nachricht ist länger als 1.000.000 Byte |
| `engine_not_ready` | der Prozess läuft noch nicht (nur in den ersten Augenblicken nach dem Start) |

### 11.5 Ordnerwahl

Das Frontend ruft den Ordnerdialog von Tauri auf (nur Ordner, ein Eintrag). Der gewählte Pfad geht als Text in `target_dir` oder `project_root`. Die Brücke prüft ihn nicht, das macht die Engine (`check_target`, `invalid_settings`). Im Browser-Modus (ohne Tauri) ist der Dialog gesperrt.

### 11.6 Neue Chat-Entwürfe sehen

Das MCP legt Entwürfe als Dateien ab, die Engine sendet kein Ereignis dazu. Das Frontend fragt deshalb mit `list_inbox` nach: alle **3 Sekunden**, solange das Fenster sichtbar ist und keine Erzeugung läuft, und sofort, wenn das Fenster den Fokus bekommt. Ein höherer Zähler im Reiter "Inbox" genügt als Hinweis, die App öffnet nie von selbst einen Entwurf. Später kann die Brücke den Entwurfsordner überwachen und `inbox-changed` senden, das Frontend behandelt beides gleich.

### 11.7 Sicherheit

- Die Rechte der App (Tauri-Capabilities) erlauben genau: die Befehle `engine_request` und `engine_restart`, die drei Befehle des Selbst-Updates (11.8) sowie den Ordnerdialog. Kein allgemeiner Shell-Zugriff, kein Dateizugriff aus dem Frontend, kein Netzwerk.
- Die Oberfläche lädt keine Inhalte von außen (keine Schriften, Bilder oder Skripte aus dem Netz) und zeigt Texte nie als HTML.
- Zugangsdaten gehen nie durch die Brücke. Maskierte Ausgabe (`[hidden]`) wird nicht verändert und nicht zusätzlich gefiltert.

### Betriebssysteme (Linux ab 0.3.0)

- `terminal` und `editor` in den Einstellungen sind Wahlmöglichkeiten, keine Systemfrage. `terminal`: `auto` (Standard) oder `warp`, `iterm2`, `apple-terminal` (macOS) beziehungsweise `warp-terminal`, `gnome-terminal`, `konsole`, `xfce4-terminal`, `kitty`, `alacritty`, `x-terminal-emulator` (Linux) beziehungsweise `windows-terminal`, `powershell`, `cmd` (Windows). `editor`: `auto` (Standard), `codium`, `code` oder `cursor`. Bei `auto` nimmt die Engine das erste installierte Programm in dieser Reihenfolge; auf dem Mac ist das Apple-Terminal immer da. Ein ausdrücklich gewähltes, aber nicht installiertes Programm wird nicht ersetzt: Warnung `apps.missing`. Die App-ID `warp` in `apps_to_open` steht auf allen Systemen für „das Terminal“.
- `get_options` liefert zusätzlich `platform` (`"macos"`, `"linux"` oder `"windows"`) und `app_labels`: die Namen der vier „Danach öffnen“-Programme (`warp`, `editor`, `finder`, `docker`): bei `warp` und `editor` der Name des Programms, das wirklich öffnen würde (zum Beispiel `iTerm2`, `VSCodium`), sonst `Terminal` und `Editor`; `finder` heißt macOS `Finder`, Linux `File manager`. Die IDs bleiben auf allen Systemen gleich (`warp` steht für „das Terminal“). Das Frontend zeigt `app_labels` an und pflegt keine eigenen Programmnamen.
- Linux öffnet Terminal, Editor und Dateimanager ohne zu warten (eigener Prozess). Das Terminal wird aus einer festen Liste gewählt (Warp, GNOME Terminal, Konsole, Xfce, Kitty, Alacritty, `x-terminal-emulator`), der Editor über seinen Befehl (`codium`, `code`, `cursor`), der Dateimanager über `xdg-open`. Docker Desktop gibt es unter Linux nicht: `docker` in `apps_to_open` wird dort stillschweigend übersprungen.
- Der Datenordner liegt auf Linux unter `$XDG_DATA_HOME/project-generator` (sonst `~/.local/share/project-generator`), auf macOS unverändert unter `~/Library/Application Support/project-generator`.
- Windows öffnet den Explorer (`explorer`), den Editor (Befehl `codium`, `code` oder `cursor`) und ein Terminal (`auto`: Windows Terminal `wt -d <Ordner>`, sonst PowerShell, sonst `cmd`; die beiden letzten bekommen ein eigenes Konsolenfenster im Projektordner). Alle werden ohne Warten gestartet, ohne dass ein Konsolenfenster aufblitzt (außer dem gewünschten Terminal). Docker Desktop wird unter Windows noch nicht geöffnet (`docker` in `apps_to_open` wird übersprungen). Datenordner: `%APPDATA%\project-generator`.

### 11.8 Selbst-Update (seit 0.18.0)

Der Hinweis auf eine neue Version kommt weiter von der Engine (5.17). Installieren kann nur die Brücke. Nichts wird ohne Klick installiert oder neu gestartet.

| Befehl | Wirkung |
|---|---|
| `app_update_supported` | `true`, wenn sich diese Installation selbst ersetzen kann: nicht in Entwicklungs-Builds, unter Linux nur als AppImage. Bei `false` zeigt die Oberfläche nur den Link. |
| `app_update_download` | liest `latest.json` des neuesten Releases, lädt die Datei des Systems, prüft ihre Signatur. Ereignisse `update-progress` `{ downloaded, total }` (`total` kann `null` sein). Ergebnis: die Versionsnummer. Installiert nichts. |
| `app_update_apply` | beendet die Engine, installiert das Geladene und startet Rib neu. Unter Windows beendet der Installer die App selbst. Kehrt nur bei einem Fehler zurück, die Engine läuft dann wieder. |

Fehler sind feste Texte (Texte für Menschen pflegt das Frontend): `update_unsupported`, `update_check_failed`, `update_not_found`, `update_download_failed`, `update_install_failed`. Die Oberfläche sperrt beide Knöpfe, solange ein Projekt erzeugt oder nachgerüstet wird.

**Release:** Signiert wird mit den GitHub-Geheimnissen `TAURI_SIGNING_PRIVATE_KEY` und `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`; der öffentliche Teil steht in `tauri.conf.json`. Der Workflow „Build app“ lädt die signierten Dateien hoch und schreibt `latest.json` erst, wenn alle vier Systeme gebaut sind (nur Lauf mit `tag` und `platform: all`). Bis dahin meldet das Aktualisieren `update_check_failed`. Lokale Builds brauchen keinen Schlüssel.
