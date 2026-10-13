const {
    app,
    BrowserWindow,
    ipcMain,
    nativeTheme,
    autoUpdater,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { spawn, spawnSync } = require("node:child_process");
const dotenv = require("dotenv");

// 1. Core structural roots must be calculated first
const isPackaged = app.isPackaged;

const testRuntimePath = isPackaged
    ? path.join(process.resourcesPath, "test-runtime")
    : path.join(__dirname, "test-runtime");

const abortFilePath = path.join(testRuntimePath, "abort_signal.txt");

const nodeExecutable = isPackaged
    ? path.join(process.resourcesPath, "node.exe")
    : path.join(__dirname, "bin", "node.exe"); // Changed from rootAppPath to __dirname for consistency

const envPath = isPackaged
    ? path.join(testRuntimePath, ".env")
    : path.join(testRuntimePath, ".env"); // Simplified to match clean hierarchy

// 2. Load environment variables
dotenv.config({ path: envPath });

console.log("=========================================");
console.log("Electron Main Bootstrapped Environment:");
console.log("Searching for .env file at:", envPath);
console.log("Loaded BASE_URL:", process.env.BASE_URL);
console.log("=========================================");

// 3. User Data Space (Dynamic Git Clone Directories)
const testRepoUrl = `https://github.com/kiwiKaptain/playwright-tests.git`;
const testProjectsPath = path.join(app.getPath("userData"), "test-projects");
const testProjectPath = path.join(testProjectsPath, "playwright-tests");

// 4. Secondary folders (Inheriting testRuntimePath cleanly)
// FIX: Swapped to the production global orchestrator entry point file
const playwrightCli = path.join(
    testRuntimePath,
    "node_modules",
    "playwright",
    "cli.js",
);

const runtimeWorkspacePath = path.join(testRuntimePath, "workspace");
// const blobsReportPath = path.join(runtimeWorkspacePath, "blob-report");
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

const feedUrl = "http://localhost:8080";

let mainWindow;
let testProcess = null;
let wasManuallyStopped = false;

function createInputDialog() {
    const dialogWindow = new BrowserWindow({
        width: 400,
        height: 250,
        parent: mainWindow,
        modal: true,
        show: false,
        frame: false,
        transparent: true,
        webPreferences: {
            preload: path.join(__dirname, "preload.js"),
        },
    });

    dialogWindow.loadFile("configurations.html");
    dialogWindow.once("ready-to-show", () => dialogWindow.show());
}

// 1. Listen for the trigger event from the main UI
ipcMain.on("open-input-dialog", () => {
    createInputDialog();
});

// Listen for submission from the input dialog
ipcMain.on("submit-input-data", (event, data) => {
    console.log("Received data from custom dialog:", data);
});

function runGit(args, cwd = undefined) {
    console.log("=========================================");
    console.log("Electron Main Bootstrapped Environment:");
    console.log("Loaded BASE_URL:", process.env.BASE_URL);
    console.log("=========================================");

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
                resolve({
                    stdout,
                    stderr,
                });
            } else {
                reject(new Error(`git ${args[0]} failed (${code}): ${stderr}`));
            }
        });
    });
}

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
            // Skip copying node_modules or system folders if they accidentally leak in
            if (entry.name === "node_modules" || entry.name === ".git")
                continue;
            syncDirectory(srcPath, destPath);
        } else {
            // Only copy if the file is new or has a different size/timestamp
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
                // Sync timestamps so we don't blindly recopy it next time
                fs.utimesSync(destPath, srcStat.atime, srcStat.mtime);
            }
        }
    }
}

async function initializeTestRepository() {
    await fs.promises.mkdir(testProjectsPath, {
        recursive: true,
    });

    const gitFolder = path.join(testProjectPath, ".git");
    const repositoryExists = fs.existsSync(gitFolder);

    if (!repositoryExists) {
        console.log("Test repository does not exist. Cloning...");

        await runGit(["clone", testRepoUrl, testProjectPath]);

        console.log("Test repository cloned.");
        console.log("Test project path:", testProjectPath);
    } else {
        console.log("Test repository already exists. Updating...");

        await runGit(["pull", "--ff-only"], testProjectPath);

        console.log("Test repository updated.");
        console.log("Test project path:", testProjectPath);
    }

    return testProjectPath;
}

async function getTestFiles() {
    const testsPath = testProjectPath;
    const files = [];

    async function scanDirectory(directory) {
        const entries = await fs.promises.readdir(directory, {
            withFileTypes: true,
        });

        for (const entry of entries) {
            const fullPath = path.join(directory, entry.name);

            if (entry.isDirectory()) {
                // Skip common large dependency folders if they exist in repo
                if (entry.name === "node_modules" || entry.name === ".git")
                    continue;
                await scanDirectory(fullPath);
                continue;
            }

            if (
                entry.name.endsWith(".spec.ts") ||
                entry.name.endsWith(".test.ts")
            ) {
                // Returns standard paths like "tests/metrix-hub/logs.spec.ts"
                const relativePath = path.relative(testProjectPath, fullPath);
                files.push(relativePath.replace(/\\/g, "/")); // Standardize to forward slashes for cross-platform UI
            }
        }
    }

    if (fs.existsSync(testsPath)) {
        await scanDirectory(testsPath);
    }

    return files;
}

ipcMain.handle("test-repository:get-files", async () => {
    try {
        const files = await getTestFiles();

        return {
            success: true,
            files,
        };
    } catch (error) {
        return {
            success: false,
            message: error.message,
        };
    }
});

ipcMain.handle("dark-mode:toggle", () => {
    if (nativeTheme.shouldUseDarkColors) {
        nativeTheme.themeSource = "light";
    } else {
        nativeTheme.themeSource = "dark";
    }
    return nativeTheme.shouldUseDarkColors;
});

ipcMain.handle("dark-mode:system", () => {
    nativeTheme.themeSource = "system";
});

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1200,
        height: 800,

        webPreferences: {
            preload: path.join(__dirname, "preload.js"),
            contextIsolation: true,
            nodeIntegration: false,
        },
    });

    mainWindow.loadFile(path.join(__dirname, "index.html"));
}

function parsePlaywrightList(stdout) {
    const lines = stdout.split(/\r?\n/);
    const groups = new Map();

    for (const line of lines) {
        const trimmed = line.trim();

        if (!trimmed) continue;
        if (trimmed.startsWith("Listing tests:")) continue;
        if (trimmed.startsWith("Total:")) continue;

        const parts = trimmed.split("›").map((part) => part.trim());

        // A valid line must have at least: [project] › file:line:col › title
        if (parts.length < 3) {
            continue;
        }

        const projectPart = parts[0]; // e.g., "[chromium]"
        const location = parts[1]; // e.g., "metrix-hub\assets.spec.ts:71:7"

        // FIXED REGEX: Uses standard ending anchor \$ with NO double backslashes
        const locationMatch = location.match(/^(.*):(\d+):(\d+)$/);

        if (!locationMatch) {
            console.warn("Could not parse Playwright test location:", location);
            continue;
        }

        const file = locationMatch[1];
        const lineNumber = Number(locationMatch[2]);
        const column = Number(locationMatch[3]);

        const testTitle = parts[parts.length - 1];

        // Everything between the location (parts[1]) and the test title (last item) is a suite name
        const suites = parts.slice(2, -1);

        // Group tests by their suite sequence (e.g., "Variable CRUD") or default to "Ungrouped"
        const groupTitle = suites.length > 0 ? suites.join(" › ") : "Ungrouped";

        if (!groups.has(groupTitle)) {
            groups.set(groupTitle, {
                title: groupTitle,
                tests: [],
            });
        }

        groups.get(groupTitle).tests.push({
            id: `${file}:${lineNumber}:${column}`,
            testCaseId: `${String(
                groups.get(groupTitle).tests.length + 1,
            ).padStart(3, "0")}`,
            title: testTitle,
            file,
            line: lineNumber,
            column,
            location,
            suites,
            project: projectPart.replace(/[\[\]]/g, ""), // e.g., "chromium"
        });
    }

    // return Array.from(groups.values());

    const resultMatrix = Array.from(groups.values());

    resultMatrix.sort((groupA, groupB) => {
        return groupA.title.localeCompare(groupB.title, undefined, {
            numeric: true,
            sensitivity: "base",
        });
    });

    return resultMatrix;
}

ipcMain.handle("tests:list", async (event, websiteFolder) => {
    return new Promise((resolve) => {
        console.log("Test runtime:", testRuntimePath);
        console.log("Test Repo:", testProjectPath);
        console.log("Node:", nodeExecutable);
        console.log("Playwright CLI:", playwrightCli);
        console.log("Browsers:", browsersPath);
        console.log("Config Path: ", runtimeConfigPath);

        try {
            console.log("Syncing tests to runtime workspace...");
            syncDirectory(testProjectPath, runtimeWorkspacePath);
        } catch (syncError) {
            console.error("Sync failed:", syncError);
            return resolve({
                success: false,
                message: `Sync error: ${syncError.message}`,
            });
        }

        if (!fs.existsSync(nodeExecutable)) {
            resolve({
                success: false,
                tests: [],
                error: `Bundled Node not found: ${nodeExecutable}`,
            });

            return;
        }

        if (!fs.existsSync(playwrightCli)) {
            resolve({
                success: false,
                tests: [],
                error: `Playwright CLI not found: ${playwrightCli}`,
            });

            return;
        }

        const args = [playwrightCli, "test", "--list"];

        if (websiteFolder) {
            args.push(websiteFolder);
        }

        const listProcess = spawn(nodeExecutable, args, {
            // cwd: testRuntimePath,
            // cwd: testProjectPath,
            cwd: runtimeWorkspacePath,

            env: {
                ...process.env,
                NODE_PATH: path.join(testRuntimePath, "node_modules"),
                PLAYWRIGHT_BROWSERS_PATH: browsersPath,
                // PLAYWRIGHT_CHROMIUM_CHANNEL: "chrome",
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
            console.log("Playwright exit code:", code);
            // console.log("stdout:", stdout);
            console.log("stderr:", stderr);

            if (code !== 0) {
                resolve({
                    success: false,
                    tests: [],
                    error:
                        stderr ||
                        stdout ||
                        `Playwright exited with code ${code}`,
                });

                return;
            }

            const tests = parsePlaywrightList(stdout);
            // console.log("Parsed tests:", JSON.stringify(tests, null, 2));

            resolve({
                success: true,
                tests,
            });
        });
    });
});

ipcMain.handle(
    "playwright:run",
    async (event, selectedTests, userInputUrl, credentials) => {
        return new Promise((resolve) => {
            if (fs.existsSync(abortFilePath)) {
                fs.unlinkSync(abortFilePath); // Remove old signal
            }

            if (testProcess) {
                resolve({
                    success: false,
                    message: "Tests are already running",
                });

                return;
            }

            if (!Array.isArray(selectedTests) || selectedTests.length === 0) {
                resolve({
                    success: false,
                    message: "No tests selected",
                });

                return;
            }

            const normalizedTests = selectedTests.map((test) => {
                return test
                    .replace(/^\[[^\]]+\]\s*›\s*/, "")
                    .replace(/\\/g, "/")
                    .trim();
            });

            const configPath = path.join(
                runtimeWorkspacePath,
                // testRuntimePath,
                "playwright.config.ts",
            );

            const runnerPath = path.join(
                testRuntimePath,
                "playwright-runner.js",
            );

            const args = [
                runnerPath,
                playwrightCli, // wrapper reads this as argv[2]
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
                    PLAYWRIGHT_HTML_OPEN: "never", // important: otherwise the html reporter can block waiting after failures
                    BASE_URL: userInputUrl,
                    TEST_USERNAME: credentials.username,
                    TEST_PASSWORD: credentials.password,
                },
                stdio: ["ignore", "pipe", "pipe", "ipc"], // 4th entry = IPC channel
            });

            // const args = [
            //     playwrightCli,
            //     "test",
            //     ...normalizedTests,
            //     "--config",
            //     // runtimeConfigPath,
            //     configPath,
            //     "--workers=1",
            //     "--reporter",
            //     `${reporterPath},blob,html`,
            // ];

            // console.log("Starting Playwright:");
            // console.log(process.execPath, args);

            // testProcess = spawn(nodeExecutable, args, {
            //     // cwd: testRuntimePath,
            //     // cwd: testProjectPath,
            //     cwd: runtimeWorkspacePath,

            //     env: {
            //         ...process.env,
            //         PLAYWRIGHT_BROWSERS_PATH: browsersPath,
            //         // PLAYWRIGHT_CHROMIUM_CHANNEL: "chrome"
            //         BASE_URL: userInputUrl,
            //         TEST_USERNAME: credentials.username,
            //         TEST_PASSWORD: credentials.password,
            //     },

            //     stdio: ["pipe", "pipe", "pipe"],
            // });

            console.log("Spawned PID:", testProcess.pid);
            console.log("Spawned executable:", nodeExecutable);

            let reporterBuffer = "";

            testProcess.stdout.on("data", (data) => {
                reporterBuffer += data.toString();

                const lines = reporterBuffer.split(/\r?\n/);
                reporterBuffer = lines.pop() || "";

                for (const outputLine of lines) {
                    if (!outputLine.trim()) {
                        continue;
                    }

                    try {
                        const event = JSON.parse(outputLine);

                        console.log("[Reporter]", event);

                        if (mainWindow && !mainWindow.isDestroyed()) {
                            mainWindow.webContents.send(
                                "playwright:event",
                                event,
                            );
                        }
                    } catch (error) {
                        console.error("Invalid reporter JSON:", outputLine);
                    }
                }
            });

            testProcess.stderr.on("data", (data) => {
                const text = data.toString();
                console.error("[Playwright]", text);
            });

            testProcess.on("error", (error) => {
                console.error("Playwright process error:", error);

                testProcess = null;

                resolve({
                    success: false,
                    message: error.message,
                });
            });

            // testProcess.on("close", async (code) => {
            //     console.log("Playwright finished:", code);

            //     // 1. Identify if it was an intentional stop via our global flag
            //     const isInterrupted = wasManuallyStopped;
            //     wasManuallyStopped = false; // Reset the flag for subsequent runs

            //     // 2. RECOVER THE REPORT DIRECTLY
            //     if (isInterrupted) {
            //         console.log(
            //             "Rebuilding HTML dashboard index for the force-killed run...",
            //         );

            //         const mergeResult = spawnSync(
            //             "npx.cmd",

            //             [
            //                 "playwright",
            //                 "merge-reports",
            //                 "--reporter",
            //                 `html`,
            //                 blobsReportPath,
            //             ],
            //             {
            //                 shell: true, // 💡 SECURE: Removes the security vulnerability warning cleanly
            //                 cwd: runtimeWorkspacePath, // Anchor execution directly inside your active workspace
            //                 env: {
            //                     ...process.env,
            //                     PLAYWRIGHT_HTML_OUTPUT_DIR:
            //                         playwrightReportPath, // 💡 Forces layout output destination
            //                 },
            //             },
            //         );

            //         if (mergeResult.status === 0) {
            //             console.log(
            //                 "✅ Report merging successfully completed!",
            //             );
            //         } else {
            //             console.error(
            //                 "❌ Report merging failed with exit code:",
            //                 mergeResult.status,
            //             );
            //             // 💡 PRINT THE ACTUAL PLAYWRIGHT ERROR:
            //             if (mergeResult.stdout) {
            //                 console.error(
            //                     "Playwright stdout:",
            //                     mergeResult.stdout.toString(),
            //                 );
            //             }
            //             if (mergeResult.stderr) {
            //                 console.error(
            //                     "Playwright error details (stderr):",
            //                     mergeResult.stderr.toString(),
            //                 );
            //             }
            //         }

            //         // 3. STREAM THE MISSING EVENT DATA TO YOUR EVENT LISTENER
            //         // This ensures case "run-finished" executes inside electronBridge.onPlaywrightEvent
            //         if (mainWindow && !mainWindow.isDestroyed()) {
            //             mainWindow.webContents.send("playwright:event", {
            //                 type: "run-finished",
            //                 status: "interrupted", // Tell the UI it was canceled
            //                 duration: 0,
            //             });
            //         }
            //     } else {
            //         console.error(
            //             `Missing target blob-report directory at: ${blobsReportPath}`,
            //         );
            //     }

            //     // 4. Build your final payload that resolves the core promise lifecycle
            //     const resultPayload = {
            //         code: code,
            //         interrupted: isInterrupted,
            //         reportAvailable: true,
            //     };

            //     if (mainWindow && !mainWindow.isDestroyed()) {
            //         mainWindow.webContents.send(
            //             "playwright:finished",
            //             resultPayload,
            //         );
            //     }

            //     testProcess = null;

            //     resolve({
            //         success: code === 0 || isInterrupted,
            //         interrupted: isInterrupted,
            //         exitCode: code,
            //         message: isInterrupted
            //             ? "Execution Stopped: Canceled by user."
            //             : "Failed to run tests",
            //     });
            // });

            testProcess.on("close", (code) => {
                const isInterrupted = wasManuallyStopped;
                wasManuallyStopped = false;

                if (isInterrupted) {
                    const htmlIndex = path.join(
                        playwrightReportPath,
                        "index.html",
                    );

                    // Fallback only: rebuild from blobs if the HTML report wasn't produced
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
                        if (merge.status !== 0)
                            console.error(
                                "merge-reports failed:",
                                merge.stderr?.toString(),
                            );
                    }

                    mainWindow?.webContents.send("playwright:event", {
                        type: "run-finished",
                        status: "interrupted",
                        duration: 0,
                    });
                }

                mainWindow?.webContents.send("playwright:finished", {
                    code,
                    interrupted: isInterrupted,
                    reportAvailable: fs.existsSync(
                        path.join(playwrightReportPath, "index.html"),
                    ),
                });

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

            console.log("========== PLAYWRIGHT DEBUG ==========");
            console.log("Electron:", process.execPath);
            console.log("Node:", nodeExecutable);
            console.log("Node exists:", fs.existsSync(nodeExecutable));
            console.log("Runtime:", testRuntimePath);
            console.log("Runtime exists:", fs.existsSync(testRuntimePath));
            console.log("CLI:", playwrightCli);
            console.log("CLI exists:", fs.existsSync(playwrightCli));
            console.log("Reporter:", reporterPath);
            console.log("Reporter exists:", fs.existsSync(reporterPath));
            console.log("Browsers:", browsersPath);
            console.log("Browsers exists:", fs.existsSync(browsersPath));
            console.log("CWD:", testProjectPath);
            console.log("Workspace:", runtimeWorkspacePath);
            console.log("Config Path:", runtimeConfigPath);
            console.log("Args:", args);
            console.log("userInputUrl:", userInputUrl);
            console.log("Abort:", abortFilePath);
            console.log("PlaywrightRunner:", runnerPath);
            console.log("======================================");
        });
    },
);

// ipcMain.handle("playwright:stop", async () => {
//     if (!testProcess) {
//         console.log("No active Playwright process found to stop.");
//         return;
//     }

//     console.log(
//         "Initiating graceful execution interrupt for Playwright PID:",
//         testProcess.pid,
//     );
//     wasManuallyStopped = true;

//     if (process.platform === "win32") {
//         try {
//             // Sends a native Ctrl+C break character down the active input pipe
//             testProcess.stdin.write("\x03");
//             console.log(
//                 "Sent Ctrl+C interrupt command successfully via stdin.",
//             );
//         } catch (err) {
//             console.error(
//                 "Failed to write to stdin stream, falling back:",
//                 err,
//             );
//             // Fallback if stdin was closed or disconnected unexpectedly
//             if (typeof kill === "function") {
//                 kill(testProcess.pid, "SIGINT");
//             }
//         }
//     } else {
//         try {
//             // macOS/Linux handles group signals natively without corrupting the report
//             process.kill(-testProcess.pid, "SIGINT");
//         } catch (err) {
//             console.error("Error sending SIGINT to POSIX process group:", err);
//         }
//     }
// });

// ipcMain.handle("playwright:stop", async () => {
//     if (!testProcess) {
//         return {
//             success: false,
//             message: "No tests are running",
//         };
//     }

//     console.log("Stopping Playwright...");
//     testProcess.kill();
//     testProcess = null;

//     return {
//         success: true,
//     };
// });

// ipcMain.handle("playwright:stop", async () => {
//     // const proc = testProcess;

//     // if (!proc || proc.exitCode !== null) {
//     //     return {
//     //         success: false,
//     //         message: "No running Playwright process",
//     //     };
//     // }

//     // console.log("[Stop] Playwright PID:", proc.pid);
//     // wasManuallyStopped = true;

//     // return new Promise((resolve) => {
//     //     const killer = spawn(
//     //         "taskkill",
//     //         ["/PID", String(proc.pid), "/T", "/F"],
//     //         { windowsHide: true },
//     //     );

//     //     let output = "";
//     //     let errorOutput = "";

//     //     killer.stdout.on("data", (data) => {
//     //         output += data.toString();
//     //     });

//     //     killer.stderr.on("data", (data) => {
//     //         errorOutput += data.toString();
//     //     });

//     //     killer.on("error", (error) => {
//     //         console.error("[Stop] Failed to run taskkill:", error);

//     //         resolve({
//     //             success: false,
//     //             message: error.message,
//     //         });
//     //     });

//     //     killer.on("close", (code) => {
//     //         console.log("[Stop] taskkill exit code:", code);
//     //         console.log("[Stop] stdout:", output);
//     //         console.log("[Stop] stderr:", errorOutput);

//     //         resolve({
//     //             success: code === 0,
//     //             message:
//     //                 code === 0
//     //                     ? "Playwright process tree terminated"
//     //                     : errorOutput ||
//     //                       output ||
//     //                       `taskkill exited with code ${code}`,
//     //         });
//     //     });
//     // });

//     if (!testProcess) {
//         console.log("No active Playwright process found to stop.");
//         return;
//     }

//     console.log(
//         "Initiating graceful shutdown for Playwright PID:",
//         testProcess.pid,
//     );
//     wasManuallyStopped = true; // Keeps your UI status tracking intact

//     if (process.platform === "win32") {
//         fs.writeFileSync(abortFilePath, "STOP");
//         // 💡 OPTION A: Close the input stream.
//         // For many Node runtime spawns, this signals the child process to finish up and exit.
//         testProcess.stdin.write("q\n");

//         // 💡 OPTION B: Send a native Windows graceful close signal via PowerShell
//         // This targets the process cleanly without tearing down the memory instantly.
//         // const graceFullKill = spawnSync("powershell", [
//         //     "-Command",
//         //     `(Get-Process -Id ${testProcess.pid}).CloseMainWindow()`,
//         // ]);

//         // if (graceFullKill.status === 0) {
//         //     console.log("✅ Report merging successfully completed!");
//         // } else {
//         //     console.error(
//         //         "❌ Report merging failed with exit code:",
//         //         graceFullKill.status,
//         //     );
//         //     // 💡 PRINT THE ACTUAL PLAYWRIGHT ERROR:
//         //     if (graceFullKill.stdout) {
//         //         console.error(
//         //             "Playwright stdout:",
//         //             graceFullKill.stdout.toString(),
//         //         );
//         //     }
//         //     if (graceFullKill.stderr) {
//         //         console.error(
//         //             "Playwright error details (stderr):",
//         //             mergeResult.stderr.toString(),
//         //         );
//         //     }
//         // }

//         // Fallback: If it's still alive after 3 seconds of trying to close gracefully, force kill it
//         // setTimeout(() => {
//         //     if (testProcess) {
//         //         console.warn(
//         //             "Playwright didn't respond to graceful shutdown. Force killing...",
//         //         );
//         //         spawnSync("taskkill", ["/PID", testProcess.pid, "/T", "/F"]);
//         //     }
//         // }, 3000);
//     } else {
//         // POSIX systems (Mac/Linux) naturally support standard signal events
//         testProcess.kill("SIGINT");
//     }
// });

// ipcMain.handle("playwright:stop", async () => {
//     if (!testProcess) {
//         console.log("No active Playwright process found to stop.");
//         return;
//     }

//     console.log(
//         "Initiating graceful shutdown for Playwright PID:",
//         testProcess.pid,
//     );
//     wasManuallyStopped = true;

//     // tree-kill safely passes SIGINT down the entire process tree, even on Windows
//     kill(testProcess.pid, "SIGINT", (err) => {
//         if (err) console.error("Error stopping Playwright:", err);
//     });
// });

ipcMain.handle("playwright:stop", async () => {
    if (!testProcess) return;

    wasManuallyStopped = true;

    const proc = testProcess;
    try {
        proc.send("graceful-stop"); // send ONCE; a second SIGINT makes Playwright force-exit
    } catch (err) {
        console.error("IPC send failed:", err);
    }

    // Safety net if the graceful shutdown hangs
    setTimeout(() => {
        if (testProcess === proc) {
            if (process.platform === "win32") {
                spawnSync("taskkill", ["/pid", String(proc.pid), "/T", "/F"]);
            } else {
                proc.kill("SIGKILL");
            }
        }
    }, 30000);
});

ipcMain.handle("open-playwright-report", async () => {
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
    // exec(`npx playwright show-report "${playwrightReportPath}"`);
    // return true;
});

app.whenReady().then(async () => {
    try {
        // This should include your git clone logic
        await initializeTestRepository();

        // Only create the window after repo is ready
        createWindow();

        if (app.isPackaged) {
            // Point the updater engine to the public Electron endpoint using your repository paths
            const repoOwner = "kiwiKaptain";
            const repoName = "electron-test-runner";
            const feedUrl = `https://electronjs.org${repoOwner}/${repoName}/${process.platform}-${process.arch}/${app.getVersion()}`;

            autoUpdater.setFeedURL({ url: feedUrl });

            // Safe 15-second delay on boot to allow the app to finish setting up window assets
            setTimeout(() => {
                console.log(
                    "[Updater] Querying GitHub Releases for production updates...",
                );
                autoUpdater.checkForUpdates();
            }, 15000);

            // Keep polling the endpoint in the background every 30 minutes
            setInterval(
                () => {
                    autoUpdater.checkForUpdates();
                },
                30 * 60 * 1000,
            );
        }
    } catch (error) {
        console.error("Failed to initialize test repository:", error);

        // Still create the window so the app is usable
        createWindow();

        // Notify renderer that initialization failed
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send("test-repository:error", error.message);
        }
    }

    app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});

if (app.isPackaged) {
    autoUpdater.setFeedURL({ url: feedUrl });

    // Trigger a check immediately 5 seconds after startup
    setTimeout(() => {
        autoUpdater.checkForUpdates();
    }, 5000);
}

autoUpdater.on("checking-for-update", () => {
    console.log("[Updater] Checking for update...");
});

autoUpdater.on("update-available", () => {
    console.log(
        "[Updater] An update was discovered! Downloading package in background...",
    );
});

autoUpdater.on("update-not-available", () => {
    console.log("[Updater] Current client binary is fully up to date.");
});

autoUpdater.on("update-downloaded", (event, releaseNotes, releaseName) => {
    console.log(
        "[Updater] Download finalized. Preparing deployment verification prompt.",
    );

    dialog
        .showMessageBox({
            type: "info",
            buttons: ["Restart Now", "Later"],
            title: "Application Update Available",
            message: "A new version has been successfully downloaded!",
            detail: "Click Restart to close the workspace and apply the new engine version immediately.",
        })
        .then((result) => {
            // If the user clicks the "Restart Now" index path
            if (result.response === 0) {
                autoUpdater.quitAndInstall();
            }
        });
});

autoUpdater.on("error", (err) => {
    console.error("[Updater] Execution anomaly identified:", err.message);
});

app.on("window-all-closed", () => {
    if (testProcess) {
        testProcess.kill();
        testProcess = null;
    }

    if (process.platform !== "darwin") {
        app.quit();
    }
});
