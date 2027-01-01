<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo/rib_b2_dark.svg">
    <img src="assets/logo/rib_b2_light.svg" alt="Rib. Frame the hull, ship the code." width="380">
  </picture>
</h1>

A local project bootstrapper. Rib combines project scaffolding, a preview before every change, safe retrofitting, Git/GitHub/Docker and MCP drafts with confirmation in one local desktop app. You or an LLM fill in a **draft**, you confirm it on a **review page**, and Rib creates the project: files from a template, packages with [uv](https://docs.astral.sh/uv/), checks, Git, and on request a GitHub repository with the first push.

**The model never runs anything. It only fills in a form.** Every step that touches your machine or your GitHub account happens only after you press the button.

> **Version 0.25.0, early and rough.** Tested on one Apple Silicon Mac so far. The Intel Mac, Linux and Windows builds come from the same code but have not been run on real machines yet. If something breaks or feels wrong, please tell me: open an issue or send me the console output. Bug reports and ideas are very welcome.

## What it does

1. **Draft.** You type into the app, or a chat model leaves a draft in your inbox through Rib's MCP server (tested with Claude Desktop; any MCP client that starts a local stdio server should work).
2. **Review.** The app shows exactly what will happen: target folder, file tree, packages (extras from outside the catalog are marked yellow), Git, GitHub, which apps open afterwards. Nothing happens until you click **Generate**.
3. **Generate.** Rib renders the template, installs the packages, runs the checks of the chosen language (for Python `uv add`, tests, `ruff` and `ty`), initialises Git, optionally creates a private or public GitHub repository and pushes, optionally builds and uploads a Docker image, then opens your terminal, editor and Finder. A failed run can be resumed from the last finished step.

**Add-ons.** Every backend starts as a plain project in its language with tests and checks. You tick what you want on top, and Rib generates matching code, not just the same hello-world start:

| Add-on | What it adds |
|---|---|
| MCP server | A server with one example tool, a test that starts it and asks for its tools, and the lines to register it in Claude Code and Claude Desktop. |
| API service | A small FastAPI app with a `/health` route, a test that calls it, and a Dockerfile that listens on all interfaces. |
| API service (Hono) | For Node/TypeScript projects: a small Hono app with a `/health` route, a test that calls it, and a Dockerfile that listens on all interfaces. |
| API service (Rust, Go, Java, Kotlin) | A small web service (axum for Rust, `net/http` for Go, Javalin for Java, Ktor for Kotlin) with a `/health` route, a test that calls it, and a Dockerfile. |

Each add-on installs the packages it needs and gets its own start command (`<project>-mcp`, `<project>-api`). Tick an add-on directly on the first tab. The built-in preset "Data analysis starter" fills in data packages and the data and notebook folders; your own presets are saved from a finished project ("Save as preset") and can be loaded, renamed and deleted. The label "Based on: ..." shows which preset the form started from, its cross removes it again, and "Reset options" in the header sets everything except the project name back. A weekly workflow creates one real project for the plain case, for each add-on alone and for all of them together, on Linux, macOS and Windows, and runs its checks, so a library that changes under us shows up quickly.

**Database.** Every backend can get a local Postgres database: a `compose.yaml` that listens on your computer only, `DATABASE_URL` in `.env.example`, the driver of the language (psycopg, pg, tokio-postgres, pgx, the PostgreSQL JDBC driver), a connection file and a test that runs when `DATABASE_URL` is set. Creating the project needs no Docker; you start the database later with `docker compose up -d`. It can also be added to an existing project.

**SQLite.** Every backend can also get a SQLite database, alone or next to Postgres: a connection file, a test and `SQLITE_PATH` in `.env.example` (default `data/app.sqlite`). It needs no server and no Docker. The project's README says which of the two is for what. It can be added later too.

**Packages.** Every backend has a short catalogue of packages on tab 2, and you can type your own: a PyPI name for Python, an npm name for Node/TypeScript, a crate for Rust, a module path for Go (Node, Rust and Go take an optional `@version`), `group:artifact` or `group:artifact:version` for Java and Kotlin, at most 20. Rib installs them with the tool of the language (`uv`, `npm`, `cargo`, `go`); for Java and Kotlin it writes them into `build.gradle.kts`, and without a version it takes the newest release on Maven Central. Before anything is created the review page asks the registry whether your own names exist; without the tool or without a network this check is skipped and blocks nothing. Switching or removing the backend asks first if chosen packages would be lost. In Go, `go mod tidy` removes a module again as long as no code imports it. The frontend has its own short list (for all frameworks or for React, Vue or Svelte) and its own npm names, also in projects without a backend. You choose packages when you create a project, or add single ones later with "Add to project": packages the project already declares are shown as included, and nothing is removed or upgraded.

**License.** Every project can get a license file, with or without GitHub: none, MIT, Apache-2.0 or GPL-3.0. The texts ship with Rib; MIT names your Git user name as the holder. A public repository still needs a deliberate choice.

**Projects made without Rib.** They can be in "My projects" too: open them, commit, push, create a GitHub repository, work with branches and pull requests. Everything that compares with Rib's template needs a project that Rib made: **Add to project**, the differences and updates, **Check project**, **Save as setup** and **Upload to Docker Hub**.

**Sorting.** "My projects" shows the newest project folder first; a dropdown switches to names (A–Z) and Rib remembers the choice. Linux does not report when a folder was created, so there the list stays sorted by name.

**Commands.** Every Rib project in "My projects" has a **Commands** button: the commands for exactly this project, in typing order, each with a copy button (install, database, start, tests, checks). Rib only shows them and never runs them.

**Project parts.** A project has a backend part, a frontend part, or both. The backend is one of Python, Node/TypeScript (TypeScript that Node 22.18 or newer runs as it is, with Vitest, Biome and `tsc`), Rust (checked with `cargo fmt`, `clippy` and `cargo test`), Go (checked with `gofmt`, `go vet` and `go test`), Java or Kotlin (Gradle with the wrapper in the project; `./gradlew check` runs the tests and the format check), each with an API add-on; a frontend part can get a desktop window (Tauri 2, Rust). The frontend part is React, Vue or Svelte with TypeScript on Vite, with Vitest for tests and Biome for checks and formatting (npm scripts `dev`, `build`, `test`, `lint`). With both parts, the backend stays in the project root and the frontend lives in `frontend/`; with an API add-on the dev server forwards `/api` to the API service. CI runs one job per part. Pre-commit belongs to the Python part only, packages to the backend, and every add-on to its own language; a draft that sets them without that part is rejected with a clear message. CI, AGENTS.md and the Dockerfile cover both parts. The frontend part needs Node.js 22.22.2 or newer and npm, which the review page checks before anything is created. The desktop part needs the frontend part: it adds `src-tauri/` (in `frontend/` when there is a backend too) with a small Rust program that shows the frontend in its own window, neutral placeholder icons and the command `npm run tauri dev`. It also needs Rust 1.90 or newer and the system tools from the Tauri prerequisites; the review page checks both and checks again by itself when you install something. Rib verifies the Rust part with `cargo check` in a temporary folder that it deletes afterwards. In the weekly test run that took between 1.5 and 3.5 minutes on a fresh runner and used up to about 1 GB of temporary space (measured on 22 December 2026 with Rust 1.100; a first `npm run tauri dev` builds again and took about 2 GB in `src-tauri/target/` on a Mac). The Rust part is not checked by the generated CI, the window shows only the frontend (a Python API is not started for it), and the app is not signed. The frontend part has its own add-ons, listed below. Add-ons of both parts sit inside their part's card, with an info button for what each one adds.

| Frontend add-on | Frameworks | What it adds |
|---|---|---|
| React Router, Vue Router | React, Vue | Two pages with links and a test. Svelte has no router add-on (it has no official one without SvelteKit). |
| Tailwind CSS | all three | The plugin, the import and classes in the example page. |
| TanStack Query | all three | A query client, an example query and tests that run without a network. |
| Playwright | all three | An end-to-end test in a real browser. You install the browser once with `npx playwright install chromium`; the CI does not run these tests. |

## Download

Get the file for your system from the [Releases](../../releases) page. The engine is built in; you need no Python and no clone.

| System | File |
| --- | --- |
| Mac with Apple Silicon (M1 and newer) | `Rib_0.25.0_aarch64.dmg` |
| Mac with an Intel processor | `Rib_0.25.0_x64.dmg` |
| Linux, Debian and Ubuntu | `Rib_0.25.0_amd64.deb` |
| Linux, other distributions | `Rib_0.25.0_amd64.AppImage` |
| Windows 10 and 11 | `Rib_0.25.0_x64-setup.exe` |

- You need [uv](https://docs.astral.sh/uv/) and Git installed, because the projects Rib creates use them. Frontend projects also need Node.js 22.22.2 or newer, a Node/TypeScript backend Node.js 22.18 or newer, a Rust backend Rust 1.85 or newer with Clippy and rustfmt, a Go backend Go 1.25 or newer, a Java or Kotlin backend a JDK 25 or newer (Gradle comes with the project); the review page checks this. Optional: the GitHub CLI `gh` (GitHub steps) and Docker (Dockerfile and image options).
- **Updates (from 0.18.1; in 0.18.0 the Mac app cannot find new versions):** in the settings, **Update now** downloads the new version, checks its signature and installs it after you press **Restart Rib**. Nothing is installed without your click. The Linux `.deb` cannot replace itself; there you get the download link. If you have 0.18.0 or older, download this version by hand once.
- **Mac:** open the `.dmg` and drag Rib into your Applications folder. The app is **not signed**, so macOS blocks the first start of a downloaded copy. Try to open Rib once, then go to **System Settings, Privacy & Security**, scroll down to the Security section and click **Open Anyway**; confirm once. On macOS 14 and older, right-click Rib and choose **Open** instead.
- **Linux:** install the `.deb` with `sudo apt install ./Rib_0.25.0_amd64.deb`, or make the AppImage executable (`chmod +x Rib_0.25.0_amd64.AppImage`) and start it. Built on Ubuntu 22.04, so it needs a system at least that recent.
- **Windows:** run the installer. The app is **not signed**, so SmartScreen may show "Windows protected your PC": click **More info**, then **Run anyway**. Terminal and editor are picked automatically (Windows Terminal, PowerShell or cmd; VSCodium, VS Code or Cursor).
- Beta. If your system is not listed, build from source (below).

## Run from source

Requirements: [uv](https://docs.astral.sh/uv/), Git, and for the app Node.js (22.12 or newer) and a Rust toolchain (Tauri). The engine creates real projects on macOS, Linux and Windows in a weekly test run. Running the app from source has only been tried on macOS; on Linux and Windows it should work but has not been tried by hand.

On Linux, Tauri also needs system libraries. On Debian and Ubuntu:

```bash
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev \
  libayatana-appindicator3-dev libxdo-dev libssl-dev patchelf
```

Clone this repository to `~/Developer/rib`. The app looks for the engine in exactly that folder (or in the folder named by the environment variable `RIB_REPO`).

```bash
cd ~/Developer/rib
uv sync
cd app
npm install
npm run tauri dev
```

The first start compiles the Rust part and takes a few minutes. `npm run build:app` in the `app` folder builds the downloadable app for **macOS only** (`.app` and `.dmg`). The Linux and Windows files are built by the GitHub workflow `build-app.yml`; to get them, run that workflow in your own fork.

## Use it without the app

```bash
cd ~/Developer/rib
uv run rib new examples/draft-local.json
```

`rib new` shows the same review in the terminal and asks for confirmation. `rib inbox` lists drafts that chats have left for you.

## Connect a chat (MCP)

Rib never connects to a model itself. Your chat program starts Rib's MCP server, which has fourteen tools: `get_template_options`, `open_project_draft`, `list_projects`, `get_project_status`, `preview_retrofit`, `propose_retrofit`, `preview_commit`, `propose_commit`, `propose_push`, `propose_merge`, `propose_pull_request`, `propose_github_repo`, `propose_docker_push` and `propose_project_check`. No tool of the model creates or changes a project: a chat leaves a draft or a proposal, and you run it, in the app or with a click on the card in the chat.

**Access to your existing projects is off by default.** Switch it on at the top of **Connect chat** (or under Settings), **Allow chats to see my projects and propose changes**. A chat then sees project names, their parts and add-ons, and per project the branch name, whether there are uncommitted or unpushed changes and whether the template has something new. It never gets paths outside a project, GitHub addresses, file contents or descriptions, and hidden projects stay hidden. Names can be confidential too: the chat program sends what it reads to its model. Switching it off works at once.

**What a chat can propose (same switch).** Nothing of it runs without your click, and the model itself changes nothing:

- **Add to project:** parts, catalog packages or a license, the same choices as in the app. A package that is not in the catalog cannot be proposed.
- **Commit** and **push:** the chat sees the names of the changed files; files whose names look like keys or credentials are left out, and a commit never pushes.
- **Merge** into the default branch (fast-forward only, on your computer) and **pull request** for a pushed branch.
- **GitHub** repository (a public one needs a tick) and **Docker Hub** upload with the Docker login already on your computer.
- **New project:** one click creates it on your computer, in the folder the app would offer; GitHub and Docker Hub follow with their own cards. It opens programs only if you ask for that in the chat.
- **Check project** (tests, lint, types): the checks run after your click, the card shows the last lines of a failed one with a Copy button, and the model only learns which checks passed.

**The card in the chat.** Where the chat program shows MCP Apps cards (tested with Claude Desktop, in a chat without a folder), each proposal appears as a card. One click there runs it, exactly once and only if the project is still as previewed. The buttons of the card are tools the chat program keeps from the model; that lock is enforced by the chat program, not by Rib, and does not hold against a chat that can control your screen or run commands on your computer. Without cards a chat can only leave drafts and "Add to project" proposals in the Inbox. No password or token is ever asked for in a chat. If you allowed access with an earlier version, you have to switch it on once more.

**The Inbox in the app.** Proposals you have not confirmed yet wait there too, with their content and **Confirm** / **Discard**; what you confirm on the card does not show up. A failed one stays with its reason until you discard it. Project checks are not listed, and a new project waits as a draft. Proposals expire after seven days.

**In the app:** click **Connect chat**, pick your program and confirm. Rib adds one entry named `rib` to that program's settings, leaves everything else alone and keeps a backup copy next to the file. Supported: Claude Desktop, Claude Code and Gemini CLI. Quit and reopen the program afterwards (Claude Code: start a new session).

**Other programs:** open **Other programs** in the same dialog and copy the snippet into your program's MCP settings. By hand it looks like this, with the full path to `uv` (programs with a window often do not see your shell's `PATH`). The `--directory` path points to a clone of this repository, so it only works if you cloned it (see Run from source). If you only downloaded the app, use the **Connect chat** button above: it fills in the right command for you.

```json
{
  "mcpServers": {
    "rib": {
      "command": "/full/path/to/uv",
      "args": ["run", "--directory", "/Users/YOU/Developer/rib", "rib", "mcp"]
    }
  }
}
```

Then ask for a project in plain words, for example: "I want to start a coding project with matplotlib. Set it up with Rib." The draft appears in the app's **Inbox**. You review it and decide.

## Working branches

Rib retrofits on a branch of its own. In "My projects", click the branch name on a card to see all branches with their last commits, switch to one, take it over into the default branch (fast-forward only, no commit gets lost) or tidy up Rib's own leftover branches. Each step shows what will happen first.

## Docker images

The third tab offers four steps, each including the one before: **Off**, **Dockerfile only** (the recipe, no image), **Build locally** (an image on this computer, nothing uploaded) and **Build & push**. For the push you tick one or both targets:

- **Build locally:** `docker build`, image name `<project>:latest`. With a frontend part the Dockerfile builds the site with Node and serves it with nginx on port 8080. A project with both parts gets two images, `<project>` for Python and `<project>-frontend` for the frontend; pushes add `-frontend` to the name.
- **Push to ghcr.io:** needs the GitHub repository option; image `ghcr.io/<owner>/<repo>:latest`. Sign in once with the GitHub CLI and allow package uploads: `gh auth refresh -s write:packages`, then `gh auth token | docker login ghcr.io -u "$(gh api user -q .login)" --password-stdin`.
- **Push to Docker Hub:** enter your own **Docker Hub username**; image `<username>/<project>:latest`. Sign in to Docker Desktop (or run `docker login`) first. No GitHub repository is needed.

Pushing includes building. Before you generate, the review page checks what it can: if Docker is not running it says so, and the same if your GitHub sign-in may not upload packages (ghcr.io) or the repository name is already taken in your GitHub account. These block until fixed, and the page checks again by itself when you come back to the window. If Docker looks signed out, or signed in to Docker Hub under another name than the field says, you get a yellow warning only, because Rib can read Docker's sign-in only in part. It reads server and user names, never passwords or tokens. If a registry refuses the upload, the project stays complete locally and you can resume from the Docker push step after signing in.

**Uploading later:** a project that already exists can be uploaded afterwards. In "My projects", the card of a Rib project with a Dockerfile has the button **Upload to Docker Hub**. The dialog shows the images first, asks for your Docker Hub username and, after one confirmation, builds and pushes them. Rib builds what is on disk now, and it builds all images before it pushes the first one.

**Docker Hub visibility:** a repository that `docker push` creates for the first time follows the **Default privacy** setting of your Docker Hub account (Hub, Settings, Default privacy); otherwise it is public. The image contains your project files, so set Default privacy to Private first, or create the repository by hand beforehand. Rib shows a yellow warning for this and never handles your Docker credentials. The free Docker plan includes only one private repository.

## Good to know

- **VS Code and VSCodium show a Welcome tab** in the window Rib opens. The first `Cmd+W` closes only that tab and the second closes the window, which can look like two windows. It is one window. To get rid of the tab, untick "Show welcome page on startup" on the Welcome page.
- Rib opens your apps in a fixed order: file manager, editor, terminal last, so the terminal ends up in front. On a single screen the windows lie on top of each other; the system decides where they go.
- **Pre-commit hooks** (tab 2, off by default) check the project on every commit (format or lint) and run the type check and tests before every push, in every backend language and in the frontend. With Python they are a `.pre-commit-config.yaml` for the `pre-commit` tool, without Python two plain shell scripts in `.githooks/`. They only check (Ruff's formatter is the one exception). Rib turns them on in the new Git repository; without Python it leaves them off if your Git already runs hooks of its own. In a fresh clone you turn them on once, with the command under "Commands" and in the project's README.
- **Package name hints** ("did you mean ...?" and the suggestions while you type) come from offline lists, one per language: the 8,000 most downloaded PyPI projects (a snapshot of December 2026 from [top-pypi-packages](https://hugovk.github.io/top-pypi-packages/)), an npm list from the `npm-high-impact` package (MIT), the 4,000 most downloaded crates and a short Go list kept by hand. Nothing is looked up online for the hints. Whether your extra packages exist is checked before anything is created, with `uv`, `npm view`, `cargo info` or `go list -m`.
- **Terminal and editor are settings** (default `auto`: the first one that is installed). On a Mac that is Warp, then iTerm2, then Apple's Terminal; for the editor VSCodium, then VS Code, then Cursor. You can pick one in the settings. A program you picked but have not installed is not replaced; you get a warning.

## Safety rules

- No tool for chats creates anything. Drafts are forms, nothing else.
- A chat cannot activate packages outside the catalog. It can only suggest them; you allow them in the app.
- Rib stores no passwords or tokens. GitHub goes through your own `gh` login, Docker through your own `docker login`.
- A target folder that already exists is never overwritten.

## Status and plan

- Done: engine with resumable steps, MCP server, Tauri app with review page and live console, presets, extra packages, German and English interface.
- Done: a downloadable app for Apple Silicon Macs with the engine built in; Docker build and push to ghcr.io and Docker Hub.
- Done: builds for Intel Macs, Linux and Windows, made on GitHub (Actions) together with the Apple Silicon build.
- Done: add-ons on top of a plain Python project (MCP server, API service).
- Done: React and TypeScript as a second project part, alone or together with Python (including API plus React). Checked on Linux, macOS and Windows by the weekly test run.
- Done: frontend add-ons React Router and Tailwind CSS, alone or together, in the same test run.
- Done: Vue and Svelte with TypeScript as further frontend frameworks, with Tailwind CSS (and Vue Router for Vue), in the same test run. Biome checks the Vue and Svelte files with its experimental HTML support.
- Done: TanStack Query as a frontend add-on for all three frameworks (client, example query, tests that run without a network), in the same test run.
- Done: Playwright as a frontend add-on (config, example test, `npm run test:e2e`; the browser is a one-time download by the user, not part of the CI). The weekly test run starts Chromium on Linux; Windows and macOS only list the tests.
- Done: "My projects" view: lists the projects Rib made (or you add), shows Git branch and state and a GitHub link, opens a project in your apps, starts a new project with the same setup, and hides projects from the list without deleting anything.
- Done: "Refit", stage 1. "Differences from the template" compares a project with today's template and only reads. "Add options" adds GitHub Actions CI, a Dockerfile (with `nginx.conf` for a frontend) or `AGENTS.md` to an existing project. It only runs on a clean Git tree, works on its own branch `rib-refit`, shows a preview first, never overwrites or deletes a file and runs the checks afterwards. If a check fails, the result says so and the changes stay on that branch for you to look at or discard. If writing itself fails, Rib takes back what it did. Rib commits and pushes nothing; you do that in your terminal.
- Done: "Refit", stage 2a. "Take over updates" replaces files that the template has improved since the project was made, but only files you never changed, and creates files that are new in the template. The same safety as before: clean Git tree, own branch, preview with a choice of files, checks afterwards, nothing deleted, nothing committed. Files you changed, files you deleted and files the template dropped are only reported; `pyproject.toml`, `README.md`, `LICENSE` and `AGENTS.md` are always left to you, and so is `package.json` or `Cargo.toml` once you chose packages for it, and `go.mod`. A small "Updates possible" mark on a card shows that there is a file Rib can take over.
- Done: "Remove from list" for folders outside the search folder (the folder stays untouched), and "New project with this setup" reads the packages a Python project really has from its `pyproject.toml`; for the other languages it takes the ones chosen when the project was created.
- Done: "Refit", stage 2b. Commit, push and "create the GitHub repository" from Rib, each only after your confirmation: you pick the files and write the message, files that look like secrets are flagged, a new repository is private unless you tick a box, and Rib never forces a push or stores a password (it uses your Git and `gh` login).
- Done: the desktop part (Tauri 2) for generated projects, with the Rust check on the review page, its own verification step and its own test run on Linux, macOS and Windows. Rib's own app is unchanged. A Python sidecar for the window and a release workflow for the desktop part are not included.
- Done: a help window (button "Help" in the header, German and English) that describes everything the app does, a short description on each project card in "My projects", and uploading the Docker images of an existing project to Docker Hub afterwards.
- Done (0.16.0): delete a project (type the name to confirm, moved to the trash only), one "Setups" button in the header, all card actions in one "Actions" menu (with "Remove GitHub link…"), a link to Docker Hub on the card after an upload (remembered only on your computer), and an optional hint when a newer Rib version exists (one anonymous request to GitHub at start, nothing is installed, can be switched off in the settings).
- Done (0.17.0): "Add to project" (refit stage 3) adds parts (frontend, desktop app), add-ons and the options CI, Dockerfile, `AGENTS.md`, Dependabot and pre-commit hooks to an existing project, on its own branch with a preview first, checks afterwards and a full roll-back if a step fails; files you changed stay untouched and are listed with their difference. "Check project" runs a project's checks on request without changing anything. "Create pull request" after a push on a branch of its own (never on the default branch). "Save as setup" turns a project's equipment into a setup. Missing tools such as Node come with an install command you can copy (Rib never runs it), and Cmd/Ctrl+Enter confirms the main button of a dialog.
- Done (0.18.0): Rust and Go as further backend languages, each with an API add-on; working branches in "My projects" (take over into the default branch, list, switch, tidy up); signed self-update of the app.
- Done (0.19.0): a local Postgres database for every backend, with Compose; a command list per project; the update mark only where there is something to take over.
- Done (0.20.0): package selection for Node/TypeScript, Rust and Go (catalogue and your own names with hints), installed with the tool of the language.
- Done (0.21.0): Java and Kotlin as further backend languages, each with an API add-on (Javalin, Ktor), Postgres and package selection.
- Done (0.22.0): a connected chat can read your project list and each project's state, if you switch it on (off by default).
- Done (0.23.0): a license file for every project, pre-commit hooks for every backend language and the frontend, packages for the frontend, single packages in "Add to project", SQLite next to Postgres, and a clearer restart step after an app update.
- Done (0.24.0): a connected chat can propose parts and catalog packages for a project; they wait in the inbox until you run them. A project without a license can get one with "Add to project", and Rib says so before such a project becomes public.
- Done (0.25.0): confirmation cards in the chat for adding to a project, commit, push, merge, pull request, GitHub, Docker Hub, new projects and project checks; everything you have not confirmed waits in the inbox.

The full protocol is in [`docs/contract.md`](docs/contract.md).

## License

MIT, see [LICENSE](LICENSE).
