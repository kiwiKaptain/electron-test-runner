const { app, BrowserWindow } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { spawn, spawnSync } = require("node:child_process");
const dotenv = require("dotenv");

const isPackaged = app.isPackaged;
const appRoot = path.resolve(__dirname, "..");

const testRuntimePath = isPackaged
    ? path.join(process.resourcesPath, "test-runtime")
    : path.join(appRoot, "test-runtime");

const abortFilePath = path.join(testRuntimePath, "abort_signal.txt");

const nodeExecutable = isPackaged
    ? path.join(process.resourcesPath, "node.exe")
    : path.join(appRoot, "bin", "node.exe");

const envPath = path.join(testRuntimePath, ".env");
dotenv.config({ path: envPath });

console.log("=========================================");
console.log("Electron Main Bootstrapped Environment:");
console.log("Searching for .env file at:", envPath);
console.log("Loaded BASE_URL:", process.env.BASE_URL);
console.log("=========================================");

const playwrightCli = path.join(
    testRuntimePath,
    "node_modules",
    "playwright",
    "cli.js",
);

const runtimeWorkspacePath = path.join(testRuntimePath, "workspace");
const excelFilePath = path.join(
    runtimeWorkspacePath,
    "tests",
    "metrix-hub",
    "assets",
    "write_metrixhub_test_suite.xlsx",
);
const blobsReportPath = path.join(runtimeWorkspacePath, "blob-report");
const playwrightReportPath = path.join(
    runtimeWorkspacePath,
    "playwright-report",
);
const browsersPath = path.join(testRuntimePath, "playwright-browsers");
const runtimeConfigPath = path.join(testRuntimePath, "playwright.config.ts");
const reporterPath = path.join(
    testRuntimePath,
    "reporters",
    "electron-reporter.js",
);

let testProcess = null;
let wasManuallyStopped = false;

/**
 * Parses Playwright CLI `--list` stdout into structured test groups.
 * @param {string} stdout
 * @returns {Array<{ title: string, tests: any[] }>}
 */
function parsePlaywrightList(stdout) {
    const lines = stdout.split(/\r?\n/);
    const groups = new Map();

    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        if (
            trimmed.startsWith("Listing tests:") ||
            trimmed.startsWith("Total:")
        )
            continue;

        const parts = trimmed.split("›").map((part) => part.trim());
        if (parts.length < 3) continue;

        const projectPart = parts[0];
        const location = parts[1];

        const locationMatch = location.match(/^(.*):(\d+):(\d+)$/);
        if (!locationMatch) {
            console.warn("Could not parse Playwright test location:", location);
            continue;
        }

        const file = locationMatch[1];
        const lineNumber = Number(locationMatch[2]);
        const column = Number(locationMatch[3]);
        const testTitle = parts[parts.length - 1];
        const suites = parts.slice(2, -1);
        const groupTitle = suites.length > 0 ? suites.join(" › ") : "Ungrouped";

        if (!groups.has(groupTitle)) {
            groups.set(groupTitle, {
                title: groupTitle,
                tests: [],
            });
        }

        groups.get(groupTitle).tests.push({
            id: `${file}:${lineNumber}:${column}`,
            testCaseId: `${String(groups.get(groupTitle).tests.length + 1).padStart(3, "0")}`,
            title: testTitle,
            file,
            line: lineNumber,
            column,
            location,
            suites,
            project: projectPart.replace(/[\[\]]/g, ""),
        });
    }

    const resultMatrix = Array.from(groups.values());
    resultMatrix.sort((a, b) =>
        a.title.localeCompare(b.title, undefined, {
            numeric: true,
            sensitivity: "base",
        }),
    );
    return resultMatrix;
}

/**
 * Discovers and lists all Playwright tests using `playwright test --list`.
 * @param {string} [websiteFolder]
 * @returns {Promise<{ success: boolean, tests?: any[], error?: string }>}
 */
function listTests(websiteFolder) {
    return new Promise((resolve) => {
        if (!fs.existsSync(nodeExecutable)) {
            return resolve({
                success: false,
                tests: [],
                error: `Bundled Node not found: ${nodeExecutable}`,
            });
        }

        if (!fs.existsSync(playwrightCli)) {
            return resolve({
                success: false,
                tests: [],
                error: `Playwright CLI not found: ${playwrightCli}`,
            });
        }

        const args = [playwrightCli, "test", "--list"];
        if (websiteFolder) {
            args.push(websiteFolder);
        }

        const listProcess = spawn(nodeExecutable, args, {
            cwd: runtimeWorkspacePath,
            env: {
                ...process.env,
                NODE_PATH: path.join(testRuntimePath, "node_modules"),
                PLAYWRIGHT_BROWSERS_PATH: browsersPath,
            },
            stdio: ["ignore", "pipe", "pipe"],
        });

        let stdout = "";
        let stderr = "";

        listProcess.stdout.on("data", (data) => {
            stdout += data.toString();
        });

        listProcess.stderr.on("data", (data) => {
            stderr += data.toString();
        });

        listProcess.on("error", (error) => {
            console.error("Failed to list tests:", error);
            resolve({
                success: false,
                tests: [],
                error: error.message,
            });
        });

        listProcess.on("close", (code) => {
            if (code !== 0) {
                return resolve({
                    success: false,
                    tests: [],
                    error:
                        stderr ||
                        stdout ||
                        `Playwright exited with code ${code}`,
                });
            }

            const tests = parsePlaywrightList(stdout);
            resolve({
                success: true,
                tests,
            });
        });
    });
}

/**
 * Runs selected Playwright tests and streams JSON events to mainWindow.
 * @param {string[]} selectedTests
 * @param {string} userInputUrl
 * @param {{ username?: string, password?: string }} credentials
 * @param {() => BrowserWindow | null} getMainWindow
 * @returns {Promise<{ success: boolean, interrupted?: boolean, exitCode?: number, message: string }>}
 */
function runTests(
    selectedTests,
    userInputUrl,
    userApiInputUrl,
    credentials,
    getMainWindow,
) {
    return new Promise((resolve) => {
        if (fs.existsSync(abortFilePath)) {
            fs.unlinkSync(abortFilePath);
        }

        if (testProcess) {
            return resolve({
                success: false,
                message: "Tests are already running",
            });
        }

        if (!Array.isArray(selectedTests) || selectedTests.length === 0) {
            return resolve({
                success: false,
                message: "No tests selected",
            });
        }

        const normalizedTests = selectedTests.map((test) =>
            test
                .replace(/^\[[^\]]+\]\s*›\s*/, "")
                .replace(/\\/g, "/")
                .trim(),
        );

        const configPath = path.join(
            runtimeWorkspacePath,
            "playwright.config.ts",
        );
        const runnerPath = path.join(testRuntimePath, "playwright-runner.js");

        const args = [
            runnerPath,
            playwrightCli,
            "test",
            ...normalizedTests,
            "--config",
            configPath,
            "--workers=1",
            "--reporter",
            `${reporterPath},blob,html`,
        ];

        testProcess = spawn(nodeExecutable, args, {
            cwd: runtimeWorkspacePath,
            env: {
                ...process.env,
                PLAYWRIGHT_BROWSERS_PATH: browsersPath,
                PLAYWRIGHT_HTML_OPEN: "never",
                BASE_URL: userInputUrl,
                API_URL: userApiInputUrl || "",
                TEST_USERNAME: credentials.username,
                TEST_PASSWORD: credentials.password,
            },
            stdio: ["ignore", "pipe", "pipe", "ipc"],
        });

        let reporterBuffer = "";

        testProcess.stdout.on("data", (data) => {
            reporterBuffer += data.toString();
            const lines = reporterBuffer.split(/\r?\n/);
            reporterBuffer = lines.pop() || "";

            for (const outputLine of lines) {
                if (!outputLine.trim()) continue;

                try {
                    const event = JSON.parse(outputLine);
                    const win = getMainWindow();
                    if (win && !win.isDestroyed()) {
                        win.webContents.send("playwright:event", event);
                    }
                } catch {
                    console.error("Invalid reporter JSON:", outputLine);
                }
            }
        });

        testProcess.stderr.on("data", (data) => {
            console.error("[Playwright]", data.toString());
        });

        testProcess.on("error", (error) => {
            console.error("Playwright process error:", error);
            testProcess = null;
            resolve({
                success: false,
                message: error.message,
            });
        });

        testProcess.on("close", (code) => {
            const isInterrupted = wasManuallyStopped;
            wasManuallyStopped = false;
            const win = getMainWindow();

            if (isInterrupted) {
                const htmlIndex = path.join(playwrightReportPath, "index.html");

                if (
                    !fs.existsSync(htmlIndex) &&
                    fs.existsSync(blobsReportPath)
                ) {
                    const merge = spawnSync(
                        nodeExecutable,
                        [
                            playwrightCli,
                            "merge-reports",
                            "--reporter",
                            "html",
                            blobsReportPath,
                        ],
                        {
                            cwd: runtimeWorkspacePath,
                            env: {
                                ...process.env,
                                PLAYWRIGHT_HTML_OUTPUT_DIR:
                                    playwrightReportPath,
                                PLAYWRIGHT_HTML_OPEN: "never",
                            },
                        },
                    );
                    if (merge.status !== 0) {
                        console.error(
                            "merge-reports failed:",
                            merge.stderr?.toString(),
                        );
                    }
                }

                if (win && !win.isDestroyed()) {
                    win.webContents.send("playwright:event", {
                        type: "run-finished",
                        status: "interrupted",
                        duration: 0,
                    });
                }
            }

            if (win && !win.isDestroyed()) {
                win.webContents.send("playwright:finished", {
                    code,
                    interrupted: isInterrupted,
                    reportAvailable: fs.existsSync(
                        path.join(playwrightReportPath, "index.html"),
                    ),
                });
            }

            testProcess = null;
            resolve({
                success: code === 0 || isInterrupted,
                interrupted: isInterrupted,
                exitCode: code,
                message: isInterrupted
                    ? "Execution Stopped: Canceled by user."
                    : code === 0
                      ? "Tests passed"
                      : "Tests finished with failures",
            });
        });
    });
}

/**
 * Initiates graceful shutdown of any active test process.
 */
async function stopTests() {
    if (!testProcess) return;

    wasManuallyStopped = true;
    const proc = testProcess;

    try {
        proc.send("graceful-stop");
    } catch (err) {
        console.error("IPC send failed:", err);
    }

    setTimeout(() => {
        if (testProcess === proc) {
            if (process.platform === "win32") {
                spawnSync("taskkill", ["/pid", String(proc.pid), "/T", "/F"]);
            } else {
                proc.kill("SIGKILL");
            }
        }
    }, 30000);
}

/**
 * Opens the Playwright HTML test report in an isolated BrowserWindow.
 * @returns {Promise<boolean>}
 */
async function openReport() {
    if (!fs.existsSync(playwrightReportPath)) {
        throw new Error(`Playwright report not found: ${playwrightReportPath}`);
    }

    const indexPath = path.join(playwrightReportPath, "index.html");
    if (!fs.existsSync(indexPath)) {
        throw new Error(`Playwright report index.html not found: ${indexPath}`);
    }

    const reportWindow = new BrowserWindow({
        width: 1400,
        height: 900,
        webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
        },
    });

    await reportWindow.loadFile(indexPath);
    return true;
}

/**
 * Cleanly terminates any running test process on app exit.
 */
function terminateRunningProcess() {
    if (testProcess) {
        try {
            testProcess.kill();
        } catch {}
        testProcess = null;
    }
}

module.exports = {
    testRuntimePath,
    runtimeWorkspacePath,
    playwrightReportPath,
    excelFilePath,
    listTests,
    runTests,
    stopTests,
    openReport,
    terminateRunningProcess,
};
