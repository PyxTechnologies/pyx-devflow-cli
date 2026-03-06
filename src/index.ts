#!/usr/bin/env node

import { spawnSync, spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import inquirer from "inquirer";

type GitPlatform = "github" | "gitlab";

type DevflowConfig = {
    baseBranch?: string;                 // default: dev
    branchPrefixDefault?: "feature" | "fix" | "chore" | "refactor" | "docs" | "hotfix";
    devCommand?: string;                 // default: npm run docker:build && npm run docker:dev
    checks?: string[];                   // e.g. ["npm run lint", "npm test"]
    platform?: GitPlatform;              // github or gitlab
    openPrInBrowser?: boolean;           // default: true
    defaultDraftPr?: boolean;            // default: false
    autoDeleteBranchAfterMergeHint?: boolean; // info-only hint
};

type RunResult = {
    ok: boolean;
    code: number | null;
    stdout: string;
    stderr: string;
};

const DEFAULT_CONFIG: Required<DevflowConfig> = {
    baseBranch: "dev",
    branchPrefixDefault: "feature",
    devCommand: "npm run docker:build && npm run docker:dev",
    checks: [],
    platform: "github",
    openPrInBrowser: true,
    defaultDraftPr: false,
    autoDeleteBranchAfterMergeHint: true,
};

function color(text: string, code: number) {
    return `\x1b[${code}m${text}\x1b[0m`;
}
const green = (s: string) => color(s, 32);
const yellow = (s: string) => color(s, 33);
const red = (s: string) => color(s, 31);
const cyan = (s: string) => color(s, 36);
const dim = (s: string) => color(s, 2);

function runCapture(
    command: string,
    args: string[],
    opts?: { cwd?: string; shell?: boolean }
): RunResult {
    const res = spawnSync(command, args, {
        cwd: opts?.cwd,
        shell: opts?.shell ?? process.platform === "win32",
        encoding: "utf8",
    });

    return {
        ok: res.status === 0,
        code: res.status,
        stdout: res.stdout ?? "",
        stderr: res.stderr ?? "",
    };
}

function runInherit(
    command: string,
    args: string[],
    opts?: { cwd?: string; shell?: boolean }
): boolean {
    const res = spawnSync(command, args, {
        cwd: opts?.cwd,
        shell: opts?.shell ?? process.platform === "win32",
        stdio: "inherit",
        encoding: "utf8",
    });
    return res.status === 0;
}

function runShellLineCapture(cmdLine: string, cwd?: string): RunResult {
    if (process.platform === "win32") {
        return runCapture("cmd", ["/c", cmdLine], { cwd, shell: false });
    }
    return runCapture("bash", ["-lc", cmdLine], { cwd, shell: false });
}

function runShellLineInherit(cmdLine: string, cwd?: string): boolean {
    if (process.platform === "win32") {
        return runInherit("cmd", ["/c", cmdLine], { cwd, shell: false });
    }
    return runInherit("bash", ["-lc", cmdLine], { cwd, shell: false });
}

function isGitRepo(cwd: string): boolean {
    const res = runCapture("git", ["rev-parse", "--is-inside-work-tree"], { cwd });
    return res.ok && res.stdout.trim() === "true";
}

function getRepoRoot(cwd: string): string | null {
    const res = runCapture("git", ["rev-parse", "--show-toplevel"], { cwd });
    return res.ok ? res.stdout.trim() : null;
}

function getCurrentBranch(cwd: string): string | null {
    const res = runCapture("git", ["branch", "--show-current"], { cwd });
    return res.ok ? res.stdout.trim() : null;
}

function hasRemoteOrigin(cwd: string): boolean {
    const res = runCapture("git", ["remote", "get-url", "origin"], { cwd });
    return res.ok;
}

function branchExists(cwd: string, branch: string): boolean {
    const res = runCapture("git", ["rev-parse", "--verify", branch], { cwd });
    return res.ok;
}

function sanitizeBranchName(input: string): string {
    return input
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9\s/_-]/g, "")
        .replace(/\s+/g, "-")
        .replace(/-+/g, "-")
        .replace(/^[-/]+|[-/]+$/g, "");
}

function loadConfig(repoRoot: string): Required<DevflowConfig> {
    const configPaths = [
        path.join(repoRoot, ".devflow.json"),
        path.join(repoRoot, ".devflowrc.json"),
    ];

    let userConfig: DevflowConfig = {};
    let configFound = false;
    
    for (const p of configPaths) {
        if (fs.existsSync(p)) {
            configFound = true;
            try {
                const parsed = JSON.parse(fs.readFileSync(p, "utf8")) as DevflowConfig;
                userConfig = parsed;
                console.log(green(`✓ Loaded config: ${path.basename(p)}`));
                break;
            } catch (e) {
                console.log(yellow(`⚠ Failed to parse ${path.basename(p)}. Using defaults.`));
            }
        }
    }

    if (!configFound) {
        const defaultConfigPath = path.join(repoRoot, ".devflow.json");
        try {
            fs.writeFileSync(
                defaultConfigPath,
                JSON.stringify(DEFAULT_CONFIG, null, 2) + "\n",
                "utf8"
            );
            console.log(green(`✓ Created default config: .devflow.json`));
        } catch (e) {
            console.log(yellow(`⚠ Failed to create .devflow.json. Using defaults in memory.`));
        }
    }

    return { ...DEFAULT_CONFIG, ...userConfig };
}

function commandExists(cmd: string): boolean {
    const checker = process.platform === "win32" ? "where" : "which";
    const res = runCapture(checker, [cmd]);
    return res.ok;
}

function openNewTerminalAndRun(command: string, cwd: string): boolean {
    // Keep terminal open after command exits
    if (process.platform === "win32") {
        const quotedCwd = cwd.replace(/"/g, '""');
        const cmd = `cd /d "${quotedCwd}" && ${command}`;
        spawn("cmd", ["/c", "start", "cmd", "/k", cmd], {
            detached: true,
            stdio: "ignore",
            shell: true,
        }).unref();
        return true;
    }

    if (process.platform === "darwin") {
        const escapedCwd = cwd.replace(/"/g, '\\"');
        const escapedCmd = command.replace(/"/g, '\\"');
        const appleScript = `
      tell application "Terminal"
        do script "cd \\"${escapedCwd}\\" && ${escapedCmd}"
        activate
      end tell
    `;
        const res = runCapture("osascript", ["-e", appleScript]);
        return res.ok;
    }

    // Linux best-effort
    const launchers: Array<{ bin: string; args: string[] }> = [
        { bin: "x-terminal-emulator", args: ["-e", `bash -lc 'cd "${cwd}" && ${command}; exec bash'`] },
        { bin: "gnome-terminal", args: ["--", "bash", "-lc", `cd "${cwd}" && ${command}; exec bash`] },
        { bin: "konsole", args: ["-e", "bash", "-lc", `cd "${cwd}" && ${command}; exec bash`] },
        { bin: "xfce4-terminal", args: ["--command", `bash -lc 'cd "${cwd}" && ${command}; exec bash'`] },
    ];

    for (const l of launchers) {
        if (commandExists(l.bin)) {
            spawn(l.bin, l.args, { detached: true, stdio: "ignore", shell: true }).unref();
            return true;
        }
    }

    return false;
}

async function askMainInputs(config: Required<DevflowConfig>) {
    const answers = await inquirer.prompt([
        {
            type: "input",
            name: "taskName",
            message: "Task name:",
            validate: (v: string) => (v.trim().length > 0 ? true : "Task name is required"),
        },
        {
            type: "list",
            name: "branchType",
            message: "Branch type:",
            default: config.branchPrefixDefault,
            choices: ["feature", "fix", "chore", "refactor", "docs", "hotfix"],
        },
        {
            type: "input",
            name: "issueId",
            message: "Issue ID (optional, e.g. PYX-142):",
        },
        {
            type: "confirm",
            name: "startDevServer",
            message: "Start dev server in a separate terminal?",
            default: true,
        },
    ]);

    const task = answers.taskName.trim();
    const taskSlug = sanitizeBranchName(task);
    const issueSlug = answers.issueId?.trim() ? `${sanitizeBranchName(answers.issueId.trim())}-` : "";
    const branch = `${answers.branchType}/${issueSlug}${taskSlug}`;

    return {
        taskName: task,
        branchType: answers.branchType as string,
        issueId: answers.issueId?.trim() || "",
        branch,
        startDevServer: answers.startDevServer as boolean,
    };
}

function printHelp(config: Required<DevflowConfig>) {
    console.log(cyan("\nAvailable commands:"));
    console.log(`  ${green("help")}    - show this help`);
    console.log(`  ${green("status")}  - git status (short)`);
    console.log(`  ${green("log")}     - recent commits`);
    console.log(`  ${green("diff")}    - git diff --stat`);
    console.log(`  ${green("checks")}  - run configured checks (${config.checks.length ? config.checks.join(", ") : "none"})`);
    console.log(`  ${green("pr")}      - create PR/MR now`);
    console.log(`  ${green("done")}    - finish workflow (commit/push/create PR/MR)`);
    console.log(`  ${green("abort")}   - exit without PR/MR\n`);
}

function showGitStatus(cwd: string) {
    runShellLineInherit("git status --short", cwd);
}

function showGitLog(cwd: string) {
    runShellLineInherit(`git log --oneline -10`, cwd);
}

function showGitDiffStat(cwd: string) {
    runShellLineInherit(`git diff --stat`, cwd);
}

function runConfiguredChecks(cwd: string, checks: string[]): boolean {
    if (!checks.length) {
        console.log(dim("No checks configured."));
        return true;
    }

    console.log(cyan("\nRunning checks..."));
    for (const cmd of checks) {
        console.log(dim(`> ${cmd}`));
        const ok = runShellLineInherit(cmd, cwd);
        if (!ok) {
            console.log(red(`✖ Check failed: ${cmd}`));
            return false;
        }
    }
    console.log(green("✓ All checks passed"));
    return true;
}

function gitHasChanges(cwd: string): boolean {
    const res = runCapture("git", ["status", "--porcelain"], { cwd });
    return res.ok && res.stdout.trim().length > 0;
}

function ensureBranchCreated(cwd: string, branch: string): boolean {
    if (branchExists(cwd, branch)) {
        console.log(yellow(`⚠ Branch already exists: ${branch}`));
        return runInherit("git", ["checkout", branch], { cwd, shell: false });
    }
    return runInherit("git", ["checkout", "-b", branch], { cwd, shell: false });
}

function commitChanges(cwd: string, defaultMsg: string): Promise<boolean> {
    if (!gitHasChanges(cwd)) {
        console.log(dim("No changes to commit."));
        return Promise.resolve(true);
    }

    return inquirer
        .prompt([
            {
                type: "confirm",
                name: "autoCommit",
                message: "Stage and commit changes?",
                default: true,
            },
            {
                type: "input",
                name: "commitMessage",
                message: "Commit message:",
                default: defaultMsg,
                when: (ans) => ans.autoCommit,
            },
        ])
        .then((answers) => {
            if (!answers.autoCommit) return true;

            if (!runInherit("git", ["add", "-A"], { cwd, shell: false })) return false;

            const msg = (answers.commitMessage as string).trim();
            if (!msg) {
                console.log(red("Commit message is required."));
                return false;
            }

            const res = runCapture("git", ["commit", "-m", msg], { cwd, shell: false });
            if (!res.ok) {
                const out = `${res.stdout}\n${res.stderr}`.toLowerCase();
                if (out.includes("nothing to commit")) {
                    console.log(dim("Nothing to commit."));
                    return true;
                }
                process.stdout.write(res.stdout);
                process.stderr.write(res.stderr);
                return false;
            }

            process.stdout.write(res.stdout);
            process.stderr.write(res.stderr);
            return true;
        });
}

function pushBranch(cwd: string, branch: string): Promise<boolean> {
    return inquirer
        .prompt([
            {
                type: "confirm",
                name: "pushNow",
                message: `Push branch '${branch}' to origin?`,
                default: true,
            },
        ])
        .then((answers) => {
            if (!answers.pushNow) return true;
            if (!hasRemoteOrigin(cwd)) {
                console.log(yellow("⚠ No 'origin' remote found. Skipping push."));
                return true;
            }
            return runInherit("git", ["push", "-u", "origin", branch], { cwd, shell: false });
        });
}

function detectRemotePlatform(cwd: string): GitPlatform | null {
    const res = runCapture("git", ["remote", "get-url", "origin"], { cwd });
    if (!res.ok) return null;
    const url = res.stdout.trim().toLowerCase();
    if (url.includes("github")) return "github";
    if (url.includes("gitlab")) return "gitlab";
    return null;
}

async function createPullRequestOrMR(args: {
    cwd: string;
    branch: string;
    taskName: string;
    branchType: string;
    baseBranch: string;
    config: Required<DevflowConfig>;
}): Promise<boolean> {
    const detected = detectRemotePlatform(args.cwd);
    const platform = detected ?? args.config.platform;

    const isGithub = platform === "github";
    const cli = isGithub ? "gh" : "glab";

    if (!commandExists(cli)) {
        console.log(yellow(`⚠ ${cli} CLI not found. Install it to auto-create ${isGithub ? "PRs" : "MRs"}.`));
        if (isGithub) {
            console.log(dim(`Manual: gh pr create --base ${args.baseBranch} --head ${args.branch} --fill`));
        } else {
            console.log(dim(`Manual: glab mr create --source-branch ${args.branch} --target-branch ${args.baseBranch}`));
        }
        return false;
    }

    const promptAnswers = await inquirer.prompt([
        {
            type: "confirm",
            name: "createPr",
            message: `Create ${isGithub ? "PR" : "MR"} to '${args.baseBranch}' now?`,
            default: true,
        },
        {
            type: "confirm",
            name: "draft",
            message: `Create as draft ${isGithub ? "PR" : "MR"}?`,
            default: args.config.defaultDraftPr,
            when: (a) => a.createPr,
        },
        {
            type: "input",
            name: "title",
            message: `${isGithub ? "PR" : "MR"} title:`,
            default: `${args.branchType}: ${args.taskName}`,
            when: (a) => a.createPr,
        },
        {
            type: "editor",
            name: "body",
            message: `${isGithub ? "PR" : "MR"} body (optional):`,
            when: (a) => a.createPr,
        },
    ]);

    if (!promptAnswers.createPr) return true;

    const title = (promptAnswers.title as string).trim();
    const body = (promptAnswers.body as string | undefined)?.trim() ?? "";
    const draft = Boolean(promptAnswers.draft);

    let ok = false;

    if (isGithub) {
        const ghArgs = [
            "pr", "create",
            "--base", args.baseBranch,
            "--head", args.branch,
            "--title", title,
        ];
        if (draft) ghArgs.push("--draft");
        if (body) ghArgs.push("--body", body);
        else ghArgs.push("--fill");

        ok = runInherit("gh", ghArgs, { cwd: args.cwd, shell: false });

        if (ok && args.config.openPrInBrowser) {
            runInherit("gh", ["pr", "view", "--web"], { cwd: args.cwd, shell: false });
        }
    } else {
        // glab (GitLab)
        // glab mr create --source-branch <branch> --target-branch <base> --title ...
        const glabArgs = [
            "mr", "create",
            "--source-branch", args.branch,
            "--target-branch", args.baseBranch,
            "--title", title,
        ];
        if (draft) glabArgs.push("--draft");
        if (body) glabArgs.push("--description", body);

        ok = runInherit("glab", glabArgs, { cwd: args.cwd, shell: false });

        if (ok && args.config.openPrInBrowser) {
            runInherit("glab", ["mr", "view", "--web"], { cwd: args.cwd, shell: false });
        }
    }

    return ok;
}

async function interactiveLoop(params: {
    cwd: string;
    branch: string;
    taskName: string;
    branchType: string;
    config: Required<DevflowConfig>;
}): Promise<"done" | "abort" | "pr-created" | "continue"> {
    printHelp(params.config);

    while (true) {
        const ans = await inquirer.prompt([
            {
                type: "input",
                name: "cmd",
                message: "devflow>",
            },
        ]);

        const cmd = String(ans.cmd || "").trim().toLowerCase();

        switch (cmd) {
            case "":
            case "help":
                printHelp(params.config);
                break;

            case "status":
                showGitStatus(params.cwd);
                break;

            case "log":
                showGitLog(params.cwd);
                break;

            case "diff":
                showGitDiffStat(params.cwd);
                break;

            case "checks": {
                runConfiguredChecks(params.cwd, params.config.checks);
                break;
            }

            case "pr": {
                // on-demand PR creation; branch should ideally be pushed
                const ok = await createPullRequestOrMR({
                    cwd: params.cwd,
                    branch: params.branch,
                    taskName: params.taskName,
                    branchType: params.branchType,
                    baseBranch: params.config.baseBranch,
                    config: params.config,
                });
                if (ok) return "pr-created";
                break;
            }

            case "done":
                return "done";

            case "abort":
                return "abort";

            default:
                console.log(yellow(`Unknown command: ${cmd}`));
                printHelp(params.config);
        }
    }
}

async function finalizationFlow(params: {
    cwd: string;
    branch: string;
    taskName: string;
    branchType: string;
    config: Required<DevflowConfig>;
}): Promise<void> {
    const checksFirst = await inquirer.prompt([
        {
            type: "confirm",
            name: "runChecks",
            message: "Run configured checks before commit/PR?",
            default: params.config.checks.length > 0,
        },
    ]);

    if (checksFirst.runChecks) {
        const checksOk = runConfiguredChecks(params.cwd, params.config.checks);
        if (!checksOk) {
            const proceed = await inquirer.prompt([
                {
                    type: "confirm",
                    name: "continueAnyway",
                    message: "Checks failed. Continue anyway?",
                    default: false,
                },
            ]);
            if (!proceed.continueAnyway) {
                console.log(yellow("Aborted after failed checks."));
                return;
            }
        }
    }

    const commitDefault = `${params.branchType}: ${params.taskName}`;
    const commitOk = await commitChanges(params.cwd, commitDefault);
    if (!commitOk) {
        console.log(red("Commit step failed."));
        return;
    }

    const pushOk = await pushBranch(params.cwd, params.branch);
    if (!pushOk) {
        console.log(red("Push step failed."));
        return;
    }

    await createPullRequestOrMR({
        cwd: params.cwd,
        branch: params.branch,
        taskName: params.taskName,
        branchType: params.branchType,
        baseBranch: params.config.baseBranch,
        config: params.config,
    });

    if (params.config.autoDeleteBranchAfterMergeHint) {
        console.log(dim("\nTip: enable 'Delete branch after merge' in GitHub/GitLab repo settings."));
    }
}

async function main() {
    const cwd = process.cwd();
    
    // Parse command-line arguments
    const args = process.argv.slice(2);
    const resumeMode = args.includes("--resume") || args.includes("--continue") || args.includes("-r");
    
    if (args.includes("--help") || args.includes("-h")) {
        console.log(cyan("DevFlow CLI"));
        console.log("\nUsage:");
        console.log("  devflow                Start new branch workflow");
        console.log("  devflow --resume       Resume interactive mode on current branch");
        console.log("  devflow --continue     Alias for --resume");
        console.log("  devflow -r             Short alias for --resume");
        console.log("  devflow --help         Show this help");
        process.exit(0);
    }

    console.log(cyan("DevFlow CLI"));
    console.log(dim(`Working directory: ${cwd}`));

    if (!isGitRepo(cwd)) {
        console.error(red("✖ Current path is not a Git repository."));
        process.exit(1);
    }

    const repoRoot = getRepoRoot(cwd);
    if (!repoRoot) {
        console.error(red("✖ Failed to detect repo root."));
        process.exit(1);
    }

    const config = loadConfig(repoRoot);

    const current = getCurrentBranch(repoRoot);
    console.log(green(`✓ Git repo detected: ${repoRoot}`));
    if (current) console.log(dim(`Current branch: ${current}`));

    // Resume mode: skip branch creation, go directly to interactive loop
    if (resumeMode) {
        if (!current) {
            console.error(red("✖ No current branch detected."));
            process.exit(1);
        }
        
        // Extract branch type and task name from current branch
        const branchMatch = current.match(/^(feature|fix|chore|refactor|docs|hotfix)\/(.+)$/);
        if (!branchMatch) {
            console.log(yellow(`⚠ Current branch '${current}' doesn't match expected format.`));
            console.log(dim("Expected format: feature/task-name, fix/bug-name, etc."));
        }
        
        const branchType = branchMatch?.[1] || "feature";
        const taskName = branchMatch?.[2]?.replace(/-/g, " ") || current;
        
        console.log(green(`✓ Resuming on branch: ${current}`));
        
        const loopResult = await interactiveLoop({
            cwd: repoRoot,
            branch: current,
            taskName,
            branchType,
            config,
        });

        if (loopResult === "abort") {
            console.log(yellow("Workflow aborted. Branch remains for later work."));
            process.exit(0);
        }

        if (loopResult === "pr-created") {
            console.log(green("✓ PR/MR created. Workflow complete."));
            process.exit(0);
        }

        // done
        await finalizationFlow({
            cwd: repoRoot,
            branch: current,
            taskName,
            branchType,
            config,
        });

        console.log(green("\n🎉 Workflow completed."));
        return;
    }

    const inputs = await askMainInputs(config);

    console.log(cyan(`\nBranch to create: ${inputs.branch}`));
    const proceed = await inquirer.prompt([
        {
            type: "confirm",
            name: "confirmCreate",
            message: `Create and switch to '${inputs.branch}'?`,
            default: true,
        },
    ]);
    if (!proceed.confirmCreate) {
        console.log(yellow("Cancelled."));
        process.exit(0);
    }

    const branchOk = ensureBranchCreated(repoRoot, inputs.branch);
    if (!branchOk) {
        console.error(red("✖ Failed to create/switch branch."));
        process.exit(1);
    }

    console.log(green(`✓ Switched to branch: ${inputs.branch}`));

    if (inputs.startDevServer) {
        const opened = openNewTerminalAndRun(config.devCommand, repoRoot);
        if (opened) {
            console.log(green("✓ Dev server command started in a separate terminal."));
            console.log(dim(`Command: ${config.devCommand}`));
        } else {
            console.log(yellow("⚠ Could not open a separate terminal automatically."));
            console.log(dim(`Run manually:\n${config.devCommand}`));
        }
    }

    const loopResult = await interactiveLoop({
        cwd: repoRoot,
        branch: inputs.branch,
        taskName: inputs.taskName,
        branchType: inputs.branchType,
        config,
    });

    if (loopResult === "abort") {
        console.log(yellow("Workflow aborted. Branch remains for later work."));
        process.exit(0);
    }

    if (loopResult === "pr-created") {
        console.log(green("✓ PR/MR created. Workflow complete."));
        process.exit(0);
    }

    // done
    await finalizationFlow({
        cwd: repoRoot,
        branch: inputs.branch,
        taskName: inputs.taskName,
        branchType: inputs.branchType,
        config,
    });

    console.log(green("\n🎉 Workflow completed."));
}

main().catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(red(`✖ Unexpected error: ${msg}`));
    process.exit(1);
});