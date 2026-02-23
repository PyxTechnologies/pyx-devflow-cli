# pyx-devflow-cli

# DevFlow CLI

A global TypeScript CLI tool to streamline your development workflow:

- checks the current folder is a Git repo
- creates and switches to a task branch
- starts your dev environment in a separate terminal
- stays interactive while you work
- runs checks (lint/test/typecheck)
- commits + pushes changes
- creates a PR (GitHub) or MR (GitLab) to your target branch (default: `dev`)

---

## Features

- ✅ Git repo detection
- ✅ Branch creation with naming conventions (`feature/`, `fix/`, etc.)
- ✅ Optional issue ID in branch name (`feature/pyx-142-ledger-rounding`)
- ✅ Repo-level config via `.devflow.json`
- ✅ Starts dev command in a separate terminal
- ✅ Interactive commands while you work (`status`, `log`, `diff`, `checks`, `pr`, `done`, `abort`)
- ✅ Optional checks before finalizing
- ✅ GitHub (`gh`) and GitLab (`glab`) support
- ✅ Draft PR/MR support
- ✅ Optional open PR/MR in browser after creation

---

## Requirements

Before using DevFlow CLI, make sure you have:

- **Node.js** (recommended: Node 18+)
- **Git**
- A Git repository
- For auto PR/MR creation:
  - **GitHub CLI** (`gh`) for GitHub repos, or
  - **GitLab CLI** (`glab`) for GitLab repos

### Optional (for PR/MR creation)

#### GitHub CLI
Install and authenticate:
```bash
gh auth login