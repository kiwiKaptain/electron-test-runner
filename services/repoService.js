const { app } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { spawn } = require("node:child_process");

const testRepoUrl = "https://github.com/kiwiKaptain/playwright-tests.git";
const testProjectsPath = path.join(app.getPath("userData"), "test-projects");
const testProjectPath = path.join(testProjectsPath, "playwright-tests");

/**
 * Executes a git command as a child process.
 * @param {string[]} args - Arguments to pass to git.
 * @param {string} [cwd] - Working directory for the git command.
 * @returns {Promise<{ stdout: string, stderr: string }>}
 */
function runGit(args, cwd = undefined) {
    return new Promise((resolve, reject) => {
        const git = spawn("git", args, {
            cwd,
            windowsHide: true,
        });

        let stdout = "";
        let stderr = "";

        git.stdout.on("data", (data) => {
            stdout += data.toString();
        });

        git.stderr.on("data", (data) => {
            stderr += data.toString();
        });

        git.on("error", (error) => {
            reject(error);
        });

        git.on("close", (code) => {
            if (code === 0) {
                resolve({ stdout, stderr });
            } else {
                reject(new Error(`git ${args[0]} failed (${code}): ${stderr}`));
            }
        });
    });
}

/**
 * Recursively synchronizes files from src to dest, skipping node_modules and .git,
 * and only copying files if they are new or modified.
 * @param {string} src
 * @param {string} dest
 */
function syncDirectory(src, dest) {
    if (!fs.existsSync(src)) return;
    if (!fs.existsSync(dest)) {
        fs.mkdirSync(dest, { recursive: true });
    }

    const entries = fs.readdirSync(src, { withFileTypes: true });

    for (const entry of entries) {
        const srcPath = path.join(src, entry.name);
        const destPath = path.join(dest, entry.name);

        if (entry.isDirectory()) {
            if (entry.name === "node_modules" || entry.name === ".git")
                continue;
            syncDirectory(srcPath, destPath);
        } else {
            const srcStat = fs.statSync(srcPath);
            let shouldCopy = true;

            if (fs.existsSync(destPath)) {
                const destStat = fs.statSync(destPath);
                if (
                    srcStat.mtimeMs === destStat.mtimeMs &&
                    srcStat.size === destStat.size
                ) {
                    shouldCopy = false;
                }
            }

            if (shouldCopy) {
                fs.copyFileSync(srcPath, destPath);
                fs.utimesSync(destPath, srcStat.atime, srcStat.mtime);
            }
        }
    }
}

/**
 * Clones or pulls the latest test repository.
 * @returns {Promise<string>} The project path where tests are cloned.
 */
async function initializeTestRepository() {
    await fs.promises.mkdir(testProjectsPath, { recursive: true });

    const gitFolder = path.join(testProjectPath, ".git");
    const repositoryExists = fs.existsSync(gitFolder);

    if (!repositoryExists) {
        console.log("[Repo] Cloning test repository...");
        await runGit(["clone", testRepoUrl, testProjectPath]);
        console.log("[Repo] Test repository cloned at:", testProjectPath);
    } else {
        console.log("[Repo] Pulling latest test updates...");
        await runGit(["pull", "--ff-only"], testProjectPath);
        console.log("[Repo] Test repository updated at:", testProjectPath);
    }

    return testProjectPath;
}

/**
 * Scans the test project directory for .spec.ts and .test.ts files.
 * @returns {Promise<string[]>} Relative file paths of test specs.
 */
async function getTestFiles() {
    const files = [];

    async function scanDirectory(directory) {
        const entries = await fs.promises.readdir(directory, {
            withFileTypes: true,
        });

        for (const entry of entries) {
            const fullPath = path.join(directory, entry.name);

            if (entry.isDirectory()) {
                if (entry.name === "node_modules" || entry.name === ".git")
                    continue;
                await scanDirectory(fullPath);
                continue;
            }

            if (
                entry.name.endsWith(".spec.ts") ||
                entry.name.endsWith(".test.ts")
            ) {
                const relativePath = path.relative(testProjectPath, fullPath);
                files.push(relativePath.replace(/\\/g, "/"));
            }
        }
    }

    if (fs.existsSync(testProjectPath)) {
        await scanDirectory(testProjectPath);
    }

    return files;
}

module.exports = {
    testRepoUrl,
    testProjectsPath,
    testProjectPath,
    runGit,
    syncDirectory,
    initializeTestRepository,
    getTestFiles,
};
