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

## Installation

### Global Installation

Install globally using npm:

```bash
npm install -g pyx-dev-cli
```

Or using the repository directly:

```bash
git clone <repository-url>
cd pyx-devflow-cli
npm install
npm run build
npm link
```

This makes the `devflow` command available globally.

---

## Usage

### Start New Workflow

Navigate to your Git repository and run:

```bash
devflow
```

The CLI will guide you through:

1. **Branch Creation** - Choose branch type and name
2. **Issue ID** (optional) - Link to your issue tracker
3. **Dev Environment** - Optionally start your dev server
4. **Interactive Mode** - Work on your changes with available commands:
   - `status` - Show git status
   - `log` - Show recent commits
   - `diff` - Show changes
   - `checks` - Run lint/test/typecheck
   - `pr` / `mr` - Create pull/merge request
   - `done` - Commit, push, and create PR/MR
   - `abort` - Cancel and return to previous branch
5. **Finalization** - Commit, push, and create PR/MR when ready

### Resume on Current Branch

If you closed the terminal or want to continue working on your current branch:

```bash
devflow --resume
# or
devflow --continue
# or
devflow -r
```

This skips branch creation and goes directly to the interactive mode on your current branch.

### Configuration

Create a `.devflow.json` in your repository root:

```json
{
  "platform": "github",
  "targetBranch": "dev",
  "devCommand": "npm run dev",
  "checksCommand": "npm run lint && npm test"
}
```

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