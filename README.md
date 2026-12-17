# Rib

**Frame the hull, ship the code.**

A local project bootstrapper: you or an LLM prepare a draft, you confirm it on a review page, and Rib creates the project with uv, Git and GitHub.

> **Work in progress.** Rib is at the very beginning. Nothing is usable yet, the repository is a construction site. Give us a little time, and feel free to look in again in the coming days.

## What Rib should become

Setting up a new project is always the same chore: folders, `pyproject.toml`, tools, CI, a Git repository, a GitHub repository. Rib does it for you, safely and in one go.

1. A language model (or you) fills in a **draft**: name, description, template options, packages, folders.
2. You check the draft on a **review page** that shows exactly what will happen, and you confirm it.
3. Rib creates the project from a template, installs packages with [uv](https://docs.astral.sh/uv/), runs checks, sets up Git and, if you want, creates the GitHub repository and pushes the first commit.

**The model never runs anything. It only fills in a form.** Every step that touches your machine or your GitHub account happens only after your explicit confirmation.

## Plan

- Python projects first (uv, ruff, ty, pytest), other ecosystems later
- Template engine with a step-by-step state machine, so a failed run can be resumed
- MCP server with two tools, so any compatible model can hand over a draft
- Local app (React, TypeScript, Tauri) with the review page and a read-only live console

Details are in [`docs/contract.md`](docs/contract.md).

## License

MIT, see [LICENSE](LICENSE).
