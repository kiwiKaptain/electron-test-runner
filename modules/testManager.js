/**
 * @typedef {Object} PlaywrightTest
 * @property {string} id - The unique identifier/path of the individual test.
 * @property {string} title - The descriptive title of the test case.
 * @property {string} [file] - The source file path where the test resides.
 * @property {number|string} [line] - The line number of the test in the source file.
 * @property {number|string} [column] - The column number of the test.
 */

/**
 * @typedef {Object} PlaywrightTestGroup
 * @property {string} title - The title of the describe block or group folder.
 * @property {PlaywrightTest[]} tests - An array of individual tests belonging to this group.
 */

import {
    VARIABLE_DRIVER_TEMPLATES,
    getDriverTemplate,
} from "./driverTemplates.js";

/** @type {import('../preload').electronAPI} */
const electronBridge = window["electronAPI"];

const elements = {
    // App Layout & Status Elements
    workspaceTabs: document.querySelectorAll(".workspace-tab"),
    workspacePanels: document.querySelectorAll(".tab-panel"),
    testsContainer: document.getElementById("tests-container"),
    testCount: document.getElementById("test-count"),
    totalTests: document.getElementById("total-tests"),
    runStatus: document.getElementById("run-status"),
    executeStatus: document.getElementById("execution-status"),

    // Search & Filtering Components
    searchInput: document.getElementById("test-search"),
    clearSearchButton: document.getElementById("clear-search"),
    searchResultCount: document.getElementById("search-result-count"),
    expandAllButton: document.getElementById("expandBtn"),

    // Consolidated Toolbar Action Elements
    toggleAllBtn: document.getElementById("toggleAll"),
    selectIcon: document.getElementById("selectIcon"),
    runBtn: document.getElementById("run"),
    stopBtn: document.getElementById("stop"),
    reportBtn: document.getElementById("report"),

    // Settings Modal Overlay & Form Shell
    formFields: document.getElementById("form-fields"),
    modal: document.getElementById("inputModal"),
    showBtn: document.getElementById("showModalBtn"),
    closeBtn: document.getElementById("closeModalBtn"),
    settingsForm: document.getElementById("modalForm"),

    // Credentials & Form Input Controls
    userInput: document.getElementById("modalUser"),
    urlInput: document.getElementById("baseUrlInput"),
    sameServerToggle: document.getElementById("sameServerToggle"),
    apiPortGroup: document.getElementById("apiPortGroup"),
    apiPortInput: document.getElementById("apiPortInput"),
    apiUrlGroup: document.getElementById("apiUrlGroup"),
    apiUrlInput: document.getElementById("apiUrlInput"),
    passwordInput: document.getElementById("modalPassword"),
    togglePasswordBtn: document.getElementById("togglePassword"),
    websiteDropdown: document.getElementById("modalWebsite"),

    // Parameters
    testStatus: document.getElementById("test-status"),
    parametersContainer: document.getElementById("parameters-container"),
    parametersCount: document.getElementById("parameter-count"),
    selectedTestID: document.getElementById("info-label"),
    selectedTestName: document.getElementById("selected-test-name"),
    selectedTestStatus: document.getElementById("selected-test-status"),
    selectedTestStatusText: document.getElementById("status-text"),
    selectWrapper: document.getElementById("select-wrapper"),
    driverSelect: document.getElementById("driver-type-select"),
    jsonTextArea: document.getElementById("json-textarea"),
    jsonError: document.getElementById("json-error"),
    saveParameterBtn: document.getElementById("save-parameters"),
};

/** @type {Map<string, HTMLElement>} */
const testElementCache = new Map();

/** @type {Map<string, { element: HTMLElement, container: HTMLElement, btn: HTMLElement, checkbox: HTMLInputElement, tests: HTMLElement[], searchGroup: string }>} */
const testGroupCache = new Map();

let selectedWebsiteFolder = "";
window.discoveredTests = [];
let excelColumns = [];
let excelRows = [];

/** @type {Record<string | null, string>} */
const STATUS_CONVERSION_MAP = {
    passed: "passed",
    failed: "failed",
    timedOut: "failed",
    skipped: "skipped",
    interrupted: "stopped",
    running: "running",
    null: "stopped",
    [null]: "stopped",
};

/** @type {Record<string, string>} */
const STATUS_FORMAT_MAP = {
    "not-run": "Not Run",
    running: "Running",
    passed: "Passed",
    failed: "Failed",
    skipped: "Skipped",
    stopped: "Stopped",
    timedOut: "Timed Out",
    interrupted: "Interrupted",
    null: "Stopped",
};

const HTML_ESCAPE_MAP = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
};

/**
 * Strips ANSI terminal color escape codes from text for clean HTML presentation.
 * @param {string} text
 * @returns {string}
 */
function stripAnsi(text) {
    if (!text) return "";
    return String(text).replace(
        /[\u001b\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><]/g,
        "",
    );
}

/**
 * Breaks down raw Playwright error payloads into structured headline and stack sections.
 * @param {{ message?: string, stack?: string } | null} error
 * @returns {{ headline: string, stack: string | null, full: string }}
 */
function formatErrorPayload(error) {
    if (!error)
        return {
            headline: "Test failed with no details.",
            stack: null,
            full: "",
        };

    const rawMessage = stripAnsi(error.message || "").trim();
    const rawStack = stripAnsi(error.stack || "").trim();

    let headline = rawMessage;
    let stack = rawStack;

    if (!headline && rawStack) {
        const lines = rawStack.split("\n");
        headline = lines[0] || "Assertion failure";
        stack = lines.slice(1).join("\n").trim();
    } else if (rawStack && headline && rawStack.startsWith(headline)) {
        stack = rawStack.slice(headline.length).trim();
    }

    return {
        headline: headline || "Test execution failed",
        stack: stack || null,
        full: rawStack || rawMessage,
    };
}

/**
 * Normalizes raw reporter state variations down to explicit application system states.
 * @param {string | null} status
 * @returns {string}
 */
function convertStatus(status) {
    return STATUS_CONVERSION_MAP[status] ?? "not-run";
}

/**
 * Transforms normalized internal system state values into human-readable label strings.
 * @param {string} status
 * @returns {string}
 */
function formatStatus(status) {
    return STATUS_FORMAT_MAP[status] ?? status;
}

/**
 * Sanitizes raw string data to prevent HTML structural injection distortions.
 * @param {any} value
 * @returns {string}
 */
function escapeHtml(value) {
    if (value === null || value === undefined) return "";
    return String(value).replace(/[&<>"']/g, (match) => HTML_ESCAPE_MAP[match]);
}

/**
 * Collects current parameter values from a rendered params drawer.
 * @param {HTMLElement} drawer
 * @param {Array<{ name: string, type: string }>} parameters
 * @returns {Record<string, string | number | boolean>}
 */
function collectParamValues(drawer, parameters) {
    const values = {};
    for (const param of parameters) {
        const input = drawer.querySelector(
            `[data-param-name="${CSS.escape(param.name)}"]`,
        );
        if (!input) continue;

        if (param.type === "boolean") {
            values[param.name] = input.checked;
        } else if (param.type === "number") {
            const n = parseFloat(input.value);
            values[param.name] = isNaN(n) ? input.value : n;
        } else {
            values[param.name] = input.value;
        }
    }
    return values;
}

/**
 * Loads persisted parameter values from localStorage and applies them to the drawer inputs.
 * @param {HTMLElement} drawer
 * @param {string} storageKey
 * @param {Array<{ name: string, type: string }>} parameters
 */
function loadPersistedParams(drawer, storageKey, parameters) {
    try {
        const saved = localStorage.getItem(storageKey);
        if (!saved) return;
        const values = JSON.parse(saved);
        for (const param of parameters) {
            const input = drawer.querySelector(
                `[data-param-name="${CSS.escape(param.name)}"]`,
            );
            if (!input || !(param.name in values)) continue;
            if (param.type === "boolean") {
                input.checked = Boolean(values[param.name]);
            } else {
                input.value = String(values[param.name]);
            }
        }
    } catch {
        // Silently ignore parse errors from corrupted localStorage entries
    }
}

/**
 * Persists current drawer values to localStorage.
 * @param {HTMLElement} drawer
 * @param {string} storageKey
 * @param {Array<{ name: string, type: string }>} parameters
 */
function persistParams(drawer, storageKey, parameters) {
    try {
        localStorage.setItem(
            storageKey,
            JSON.stringify(collectParamValues(drawer, parameters)),
        );
    } catch {
        // Silently ignore quota errors
    }
}

/**
 * Builds the HTML string for a single parameter input control.
 * @param {{ name: string, label: string, type: string, options?: string[], default?: string }} param
 * @returns {string}
 */
function buildParamInputHtml(param) {
    const escapedName = escapeHtml(param.name);
    const escapedDefault = escapeHtml(param.default ?? "");

    if (param.type === "boolean") {
        const isChecked = param.default === "true" ? "checked" : "";
        return `
            <label class="param-toggle-label">
                <span class="param-toggle-track">
                    <input
                        type="checkbox"
                        class="param-toggle-input"
                        data-param-name="${escapedName}"
                        ${isChecked}
                    >
                    <span class="param-toggle-thumb"></span>
                </span>
                <span class="param-toggle-value-label">${param.default === "true" ? "Enabled" : "Disabled"}</span>
            </label>`;
    }

    if (param.type === "select" && param.options && param.options.length > 0) {
        const optionsHtml = param.options
            .map((o) => {
                const selected = o === param.default ? "selected" : "";
                return `<option value="${escapeHtml(o)}" ${selected}>${escapeHtml(o)}</option>`;
            })
            .join("");
        return `<select class="param-select" data-param-name="${escapedName}">${optionsHtml}</select>`;
    }

    if (param.type === "number") {
        return `<input
            type="number"
            class="param-input"
            data-param-name="${escapedName}"
            value="${escapedDefault}"
            placeholder="Enter number…"
        >`;
    }

    // Default: text
    return `<input
        type="text"
        class="param-input"
        data-param-name="${escapedName}"
        value="${escapedDefault}"
        placeholder="Enter value…"
    >`;
}

/**
 * Returns a short type badge label for display in the parameters table.
 * @param {{ type: string, options?: string[] }} param
 * @returns {string}
 */
function getTypeBadgeLabel(param) {
    if (param.type === "select") return "select";
    return param.type;
}

export const ui = {
    getSelectedFolder() {
        return selectedWebsiteFolder;
    },

    initSidebarResizer() {
        const resizer = document.getElementById("sidebar-resizer");
        const sidebar = document.querySelector(".test-case-section");

        if (!resizer || !sidebar) return;

        // 1. Restore previously saved width if available
        const savedWidth = localStorage.getItem("sidebarWidth");
        if (savedWidth) {
            sidebar.style.width = `${savedWidth}px`;
        }

        let isResizing = false;
        let startX = 0;
        let startWidth = 0;

        // 2. Start dragging when mouse button is pressed on the resizer
        resizer.addEventListener("mousedown", (e) => {
            e.preventDefault();
            isResizing = true;
            startX = e.clientX;
            startWidth = sidebar.getBoundingClientRect().width;

            resizer.classList.add("resizing");
            document.body.style.cursor = "ew-resize";
            document.body.style.userSelect = "none";
        });

        // 3. Update width as the mouse moves anywhere in the window
        document.addEventListener("mousemove", (e) => {
            if (!isResizing) return;

            const deltaX = e.clientX - startX;
            const minWidth = 260;
            const maxWidth = window.innerWidth * 0.7;
            const newWidth = Math.min(
                Math.max(startWidth + deltaX, minWidth),
                maxWidth,
            );

            sidebar.style.width = `${newWidth}px`;
        });

        // 4. Stop dragging when mouse button is released and save width
        document.addEventListener("mouseup", () => {
            if (!isResizing) return;

            isResizing = false;
            resizer.classList.remove("resizing");
            document.body.style.cursor = "";
            document.body.style.userSelect = "";

            localStorage.setItem(
                "sidebarWidth",
                Math.round(sidebar.getBoundingClientRect().width),
            );
        });

        // 5. Double-click the divider to reset back to default 380px
        resizer.addEventListener("dblclick", () => {
            sidebar.style.width = "380px";
            localStorage.setItem("sidebarWidth", "380");
        });
    },

    // Run immediately if DOM is already loaded, otherwise wait for DOMContentLoaded
    // if (document.readyState === "loading") {
    //     document.addEventListener("DOMContentLoaded", initSidebarResizer);
    // } else {
    //     initSidebarResizer();
    // }

    syncApiUrl() {
        const isSameServer = sameServerToggle.checked;

        elements.apiPortGroup.style.display = isSameServer ? "block" : "none";
        elements.apiUrlGroup.style.display = isSameServer ? "none" : "block";
        elements.apiPortInput.required = isSameServer;
        elements.apiUrlInput.required = !isSameServer;

        if (!isSameServer) return;

        const rawBaseUrl = elements.urlInput.value.trim();
        const port = elements.apiPortInput.value.trim();

        if (!rawBaseUrl) {
            elements.apiUrlInput.value = "";
            return;
        }

        try {
            // Parse the Website URL to cleanly replace any frontend port (e.g., :3000 -> :8080)
            const parsedUrl = new URL(rawBaseUrl);
            parsedUrl.port = port; // Sets new port, or removes port if empty
            elements.apiUrlInput.value = parsedUrl.origin; // e.g., "http://192.168.1.10:8080"
        } catch {
            // Fallback while user is still typing an incomplete URL (e.g., "http://local")
            const cleanBase = rawBaseUrl
                .replace(/\/+$/, "")
                .replace(/:\d+$/, "");
            elements.apiUrlInput.value = port
                ? `${cleanBase}:${port}`
                : cleanBase;
        }
    },

    /**
     * Hydrates configuration inputs with baseline environment variables from Electron.
     */
    initializeDefaultCredentials() {
        if (!electronBridge) return;
        if (elements.urlInput) {
            elements.urlInput.value = electronBridge.baseUrl ?? "";
        }
        if (elements.apiUrlInput) {
            elements.apiUrlInput.value = electronBridge.apiUrl ?? "";
        }
        if (elements.userInput) {
            elements.userInput.value = electronBridge.defaultUser ?? "";
        }
        if (elements.passwordInput) {
            elements.passwordInput.value = electronBridge.defaultPassword ?? "";
        }
    },

    handleSearchReset() {
        if (elements.searchInput) {
            elements.searchInput.value = "";
        }
        this.filterTests("");
    },

    /**
     * Toggles the disabled state of the user interface elements based on the application's running state.
     * @param {boolean} isRunning
     */
    setRunningState(isRunning) {
        const buttons = document.querySelectorAll(
            ".toolbar .btn:not(.stop-button):not(.settings-button)",
        );

        buttons.forEach((button) => {
            button.disabled = isRunning;
        });

        if (elements.stopBtn) elements.stopBtn.disabled = !isRunning;
        if (elements.searchInput) elements.searchInput.disabled = isRunning;
        if (elements.formFields) elements.formFields.disabled = isRunning;

        testGroupCache.forEach((groupData) => {
            if (groupData.checkbox) {
                groupData.checkbox.disabled = isRunning;
            }

            groupData.tests.forEach((testEl) => {
                const childCheckbox = testEl.querySelector(".test-checkbox");
                if (childCheckbox) {
                    childCheckbox.disabled = isRunning;
                }
            });
        });
    },

    /**
     * Fast in-memory reset of all tests currently showing 'running' state to 'stopped'.
     */
    resetRunningTestsToStopped() {
        testElementCache.forEach((testElement, id) => {
            const statusElement = testElement.querySelector(".test-status");
            if (
                statusElement &&
                statusElement.classList.contains("status-running")
            ) {
                this.updateTestStatus({ id }, "stopped");
            }
        });
    },

    renderHeaderError(error) {
        // Clear previous state if no error exists
        if (!error) {
            // toggleSlot.innerHTML = "";
            // errorDrawer.innerHTML = "";
            // errorDrawer.style.display = "none";
            return;
        }

        const parsed = formatErrorPayload(error);

        // 1. Render your exact .test-error-card markup
        // errorDrawer.style.display = "none";
        // errorDrawer.innerHTML = `
        //     <div class="test-error-card">
        //         <div class="test-error-card-top">
        //             <span class="test-error-title"><span class="error-dot">●</span> Assertion Failure</span>
        //             <button type="button" class="test-error-copy" title="Copy full error">Copy</button>
        //         </div>
        //         <div class="test-error-body">
        //             <pre class="test-error-headline"><code>${escapeHtml(parsed.headline)}</code></pre>
        //             ${
        //                 parsed.stack
        //                     ? `
        //             <details class="test-error-stack-wrapper">
        //                 <summary class="test-error-stack-summary">Call Stack</summary>
        //                 <pre class="test-error-stack"><code>${escapeHtml(parsed.stack)}</code></pre>
        //             </details>
        //             `
        //                     : ""
        //             }
        //         </div>
        //     </div>
        // `;

        // // Bind Copy button
        // const copyBtn = errorDrawer.querySelector(".test-error-copy");
        // if (copyBtn) {
        //     copyBtn.addEventListener("click", (e) => {
        //         e.stopPropagation();
        //         navigator.clipboard.writeText(parsed.full).then(() => {
        //             copyBtn.textContent = "Copied!";
        //             setTimeout(() => {
        //                 copyBtn.textContent = "Copy";
        //             }, 2000);
        //         });
        //     });
        // }

        // 2. Render your exact .test-error-toggle button
        // toggleSlot.innerHTML = `
        //     <button type="button" class="test-error-toggle" title="Click to view error details">
        //         <span class="error-toggle-icon">▶</span>
        //         <span class="error-toggle-label">View Error</span>
        //     </button>
        // `;

        // const toggleBtn = toggleSlot.querySelector(".test-error-toggle");
        // toggleBtn.onclick = (e) => {
        //     e.stopPropagation();
        //     const isVisible = errorDrawer.style.display !== "none";
        //     errorDrawer.style.display = isVisible ? "none" : "block";

        //     const icon = toggleBtn.querySelector(".error-toggle-icon");
        //     const label = toggleBtn.querySelector(".error-toggle-label");
        //     if (icon) icon.classList.toggle("collapsed", isVisible);
        //     if (label)
        //         label.textContent = isVisible ? "View Error" : "Hide Error";
        //     toggleBtn.classList.toggle("active", !isVisible);
        // };
    },

    /**
     * Updates the visual DOM status representation of an individual test card.
     * The "View Error" button is ONLY created and displayed if the test has failed.
     * @param {{ id: string, title?: string }} test
     * @param {string|null} status
     * @param {{ message?: string, stack?: string } | null} [error]
     */
    updateTestStatus(test, status, error = null) {
        const convertedStatus = convertStatus(status);
        const incomingId = (test.id || "").replace(/\\/g, "/");

        // 1. O(1) in-memory cache lookup
        let testElement = testElementCache.get(incomingId);

        // 2. Suffix-match fallback across cache (handles relative vs absolute paths)
        if (!testElement) {
            for (const [cachedId, el] of testElementCache.entries()) {
                if (
                    incomingId.endsWith(cachedId) ||
                    cachedId.endsWith(incomingId)
                ) {
                    testElement = el;
                    break;
                }
            }
        }

        // 3. Fallback: DOM query if not found in memory cache
        if (!testElement && elements.testsContainer) {
            testElement = elements.testsContainer.querySelector(
                `.test[data-test-id="${CSS.escape(incomingId)}"]`,
            );
        }

        if (!testElement) {
            console.warn(
                "Could not find test element for incoming reporter ID:",
                test.id,
            );
            return;
        }

        // const statusElement = testElement.querySelector(".test-status");
        // const statusText = testElement.querySelector(".status-text");

        if (!elements.selectedTestStatus || !elements.selectedTestStatusText) {
            return;
        }

        elements.selectedTestStatus.className = `test-status status-${convertedStatus}`;
        elements.selectedTestStatusText.textContent =
            formatStatus(convertedStatus);

        // Inside updateTestStatus(test, status, error = null), right after updating statusText:
        testElement.dataset.currentStatus = convertedStatus;
        testElement.dataset.currentError = error ? JSON.stringify(error) : "";

        // Remove inline row drawer/toggle since errors now live in .selected-test-info
        testElement.querySelector(".test-error-toggle")?.remove();
        testElement.querySelector(".test-error-drawer")?.remove();

        // If this test is currently displayed in the header, update the header live!
        const headerEl = document.getElementById("selected-test-info");
        if (
            headerEl &&
            headerEl.dataset.activeTestId ===
                String(test.title.split(":")[0]).trim()
        ) {
            this.syncSelectedTestHeader(testElement);
        }

        const testMain = testElement.querySelector(".test-main");
        const existingToggle = testElement.querySelector(".test-error-toggle");
        const existingDrawer = testElement.querySelector(".test-error-drawer");

        // ONLY if the test has failed: render the "View Error" button and drawer
        // if (convertedStatus === "failed") {
        //     const parsed = formatErrorPayload(error);

        //     // 1. Create or update error drawer (kept closed until user clicks)
        //     let errorDrawer = existingDrawer;
        //     if (!errorDrawer) {
        //         errorDrawer = document.createElement("div");
        //         errorDrawer.className = "test-error-drawer";
        //         testElement.appendChild(errorDrawer);
        //     }

        //     errorDrawer.style.display = "none";
        //     errorDrawer.innerHTML = `
        //         <div class="test-error-card">
        //             <div class="test-error-card-top">
        //                 <span class="test-error-title"><span class="error-dot">●</span> Assertion Failure</span>
        //                 <button type="button" class="test-error-copy" title="Copy full error">Copy</button>
        //             </div>
        //             <div class="test-error-body">
        //                 <pre class="test-error-headline"><code>${escapeHtml(parsed.headline)}</code></pre>
        //                 ${
        //                     parsed.stack
        //                         ? `
        //                 <details class="test-error-stack-wrapper">
        //                     <summary class="test-error-stack-summary">Call Stack</summary>
        //                     <pre class="test-error-stack"><code>${escapeHtml(parsed.stack)}</code></pre>
        //                 </details>
        //                 `
        //                         : ""
        //                 }
        //             </div>
        //         </div>
        //     `;

        //     const copyBtn = errorDrawer.querySelector(".test-error-copy");
        //     if (copyBtn) {
        //         copyBtn.addEventListener("click", (e) => {
        //             e.stopPropagation();
        //             navigator.clipboard.writeText(parsed.full).then(() => {
        //                 copyBtn.textContent = "Copied!";
        //                 setTimeout(() => {
        //                     copyBtn.textContent = "Copy";
        //                 }, 2000);
        //             });
        //         });
        //     }

        //     // 2. Create or update toggle button on the test row
        //     let toggleBtn = existingToggle;
        //     if (!toggleBtn && testMain) {
        //         toggleBtn = document.createElement("button");
        //         toggleBtn.type = "button";
        //         toggleBtn.className = "test-error-toggle";
        //         toggleBtn.title = "Click to view error details";
        //         testMain.appendChild(toggleBtn);
        //     }

        //     if (toggleBtn) {
        //         toggleBtn.className = "test-error-toggle";
        //         toggleBtn.innerHTML = `
        //             <span class="error-toggle-icon">▶</span>
        //             <span class="error-toggle-label">View Error</span>
        //         `;

        //         toggleBtn.onclick = (e) => {
        //             e.stopPropagation();
        //             const isVisible = errorDrawer.style.display !== "none";
        //             errorDrawer.style.display = isVisible ? "none" : "block";

        //             const icon = toggleBtn.querySelector(".error-toggle-icon");
        //             const label = toggleBtn.querySelector(
        //                 ".error-toggle-label",
        //             );
        //             if (icon) icon.classList.toggle("collapsed", isVisible);
        //             if (label)
        //                 label.textContent = isVisible
        //                     ? "View Error"
        //                     : "Hide Error";
        //             toggleBtn.classList.toggle("active", !isVisible);
        //         };
        //     }
        // } else {
        //     // For running, passed, skipped, or not-run: completely remove toggle button and drawer
        //     existingToggle?.remove();
        //     existingDrawer?.remove();
        // }
    },

    async loadExcelParameters() {
        try {
            // const result =
            //     await window.electronAPI.readExcelSheet("DriverLogs");
            // const result = await window.electronAPI.readExcelSheet("AuditLogs");
            const result = await electronBridge.readExcelSheet(
                "MetrixHub Test Cases",
            );

            if (result.canceled) return;

            if (!result.success) {
                throw new Error(result.error);
            }

            excelColumns = result.data.columns;
            excelRows = result.data.rows;

            // console.log("Excel Columns:", excelColumns);
            // console.log("Excel Rows:", excelRows);
        } catch (error) {
            console.error("Excel loading failed:", error);
        }
    },

    // renderTestParameters(testData) {
    //     const container = document.getElementById("parameters-container");
    //     const selectedTestName = document.getElementById("selected-test-name");
    //     const parameterCount = document.getElementById("parameter-count");

    //     selectedTestName.textContent = `${testData.TestCaseID}: ${testData.TestCase}`;

    //     // Exclude test identification columns
    //     const excludedColumns = ["TestCaseID", "TestCase"];

    //     const parameterColumns = excelColumns.filter(
    //         (column) => !excludedColumns.includes(column),
    //     );

    //     // Only display parameters having values
    //     const parameters = parameterColumns
    //         .filter((column) => testData[column] !== "")
    //         .map((column) => ({
    //             name: column,
    //             value: testData[column],
    //         }));

    //     parameterCount.textContent = `${parameters.length} Parameters`;

    //     if (parameters.length === 0) {
    //         container.innerHTML = `
    //         <tr class="parameters-empty">
    //             <td colspan="4">No parameters available for this test case.</td>
    //         </tr>
    //     `;
    //         return;
    //     }

    //     container.innerHTML = parameters
    //         .map(
    //             (param) => `
    //             <tr>
    //                 <td>${escapeHtml(param.name)}</td>
    //                 <td>${escapeHtml(String(param.value))}</td>
    //                 <td>—</td>
    //                 <td>
    //                     <button class="edit-parameter-btn" type="button">
    //                         Edit
    //                     </button>
    //                 </td>
    //             </tr>
    //         `,
    //         )
    //         .join("");
    // },

    bindTextareaEvents(testData, paramColumnName) {
        const textarea = document.getElementById("json-parameters-textarea");
        const errorMsg = document.getElementById("json-error-msg");
        const formatBtn = document.getElementById("format-json-btn");
        const saveBtn = document.getElementById("save-json-btn");

        const validate = () => {
            try {
                JSON.parse(textarea.value);
                errorMsg.style.display = "none";
                textarea.style.borderColor = "#4caf50";
                saveBtn.disabled = false;
                return true;
            } catch (err) {
                errorMsg.textContent = `JSON Syntax Error: ${err.message}`;
                errorMsg.style.display = "block";
                textarea.style.borderColor = "#d32f2f";
                saveBtn.disabled = true;
                return false;
            }
        };

        // Validate as you type
        textarea.addEventListener("input", validate);

        // Format button (re-indents JSON cleanly)
        formatBtn.addEventListener("click", () => {
            if (validate()) {
                textarea.value = JSON.stringify(
                    JSON.parse(textarea.value),
                    null,
                    2,
                );
            }
        });

        // Save button (compacts JSON to 1 line, updates excelRows, and saves to Excel)
        saveBtn.addEventListener("click", async () => {
            if (!validate()) return;

            // Minify back to single-line JSON for the Excel cell
            const minifiedJson = JSON.stringify(JSON.parse(textarea.value));

            // Update the row in memory
            testData[paramColumnName] = minifiedJson;

            // Call your preload API to write excelRows back to the sheet
            if (electronBridge.writeExcelSheet) {
                await electronBridge.writeExcelSheet("AuditLogs", excelRows);
            }

            alert(`Saved parameters for ${testData.Test_ID}`);
        });
    },

    // renderTestParameters(testData) {
    //     const container = document.getElementById("parameters-container");
    //     const selectedTestName = document.getElementById("selected-test-name");
    //     const parameterCount = document.getElementById("parameter-count");
    //     console.log(testData);
    //     console.log(testData.Test_ID);
    //     console.log(testData.Title);

    //     selectedTestName.textContent = `${testData.Test_ID}: ${testData.Title}`;
    //     console.log(selectedTestName);

    //     // 1. Identify the column containing your JSON payload
    //     const paramColumnName = "Parameters"; // Change to "TestData" if that is your exact column header
    //     const rawJson = testData[paramColumnName];

    //     if (!rawJson || String(rawJson).trim() === "") {
    //         parameterCount.textContent = "0 Parameters";
    //         container.innerHTML = `
    //         <tr class="parameters-empty">
    //             <td colspan="4">No parameters available for this test case.</td>
    //         </tr>
    //     `;
    //         return;
    //     }

    //     // 2. Decode HTML entities (&apos;) and pretty-print the JSON
    //     let formattedJson = String(rawJson);
    //     let keyCount = 0;

    //     try {
    //         const cleaned = formattedJson
    //             .replace(/&apos;/g, "'")
    //             .replace(/&quot;/g, '"')
    //             .replace(/[\u201C\u201D]/g, '"');
    //         const parsed = JSON.parse(cleaned);
    //         formattedJson = JSON.stringify(parsed, null, 2);
    //         keyCount = Object.keys(parsed).length;
    //     } catch (err) {
    //         console.warn("Invalid JSON in Excel cell, showing raw text:", err);
    //     }

    //     parameterCount.textContent = `${keyCount} Parameters`;

    //     // 3. Render the Swagger-style JSON textarea inside your table container
    //     container.innerHTML = `
    //             <div class="swagger-editor">
    //                 <div>
    //                     <label for="json-textarea"><strong>${escapeHtml(paramColumnName)} (JSON)</strong></label>
    //                     <div>
    //                         <button id="format-json-btn" type="button">Format JSON</button>
    //                         <button id="save-json-btn" type="button">Save Changes</button>
    //                     </div>
    //                 </div>
    //                 <textarea
    //                     id="json-textarea"
    //                     rows="12"
    //                     spellcheck="false"
    //                 ></textarea>
    //                 <div id="json-error-msg" ></div>
    //             </div>
    //         `;

    //     // 4. Assign the formatted JSON value safely via .value (avoids HTML escaping issues)
    //     const textarea = document.getElementById("json-textarea");
    //     textarea.value = formattedJson;

    //     // 5. Attach live validation, Format, and Save listeners
    //     this.bindTextareaEvents(testData, paramColumnName);
    // },

    // createParameterForm(columns) {
    //     const container = document.getElementById("parameters-container");

    //     container.innerHTML = "";

    //     columns.forEach((column) => {
    //         // Skip TestCase because it identifies the test
    //         if (column === "TestCase") return;

    //         const row = document.createElement("tr");
    //         const nameCell = document.createElement("td");

    //         nameCell.textContent = column;

    //         const valueCell = document.createElement("td");
    //         const input = document.createElement("input");

    //         input.type = "text";
    //         input.placeholder = `Enter ${column}`;
    //         input.dataset.parameter = column;
    //         valueCell.appendChild(input);

    //         const descriptionCell = document.createElement("td");
    //         descriptionCell.textContent = "-";

    //         const actionCell = document.createElement("td");
    //         actionCell.textContent = "-";

    //         row.append(nameCell, valueCell, descriptionCell, actionCell);
    //         container.appendChild(row);
    //     });
    // },

    syncSelectedTestHeader(testElement) {
        const groupEl = document.getElementById("selected-test-group");
        // const statusEl = document.getElementById("selected-test-status");
        // const statusTextEl = statusEl?.querySelector(".status-text");
        // const toggleSlot = document.getElementById(
        //     "selected-test-error-toggle-slot",
        // );
        // const errorDrawer = document.getElementById(
        //     "selected-test-error-drawer",
        // );

        if (!testElement) {
            if (groupEl) groupEl.style.display = "none";
            if (elements.selectedTestStatus)
                elements.selectedTestStatus.style.display = "none";
            // if (elements.selectedTestStatusText)
            //     elements.selectedTestStatusText.style.display = "none";
            // this.renderHeaderError(errorDrawer, null);
            this.renderHeaderError(null);
            return;
        }

        // 1. Group / Suite Name (reads from parent suite header or Excel column)
        const groupName =
            testElement
                .closest(".suite, .test-group")
                ?.querySelector(".suite-title, .group-title")
                ?.textContent?.trim() ||
            testElement.dataset.groupName ||
            "";

        if (groupEl) {
            if (groupName) {
                groupEl.textContent = groupName;
                groupEl.style.display = "inline-flex";
            } else {
                groupEl.style.display = "none";
            }
        }

        // 2. Status Badge (reuses your exact .test-status.status-* classes)
        const status = testElement.dataset.currentStatus || "not-run";
        if (elements.selectedTestStatus && elements.selectedTestStatusText) {
            elements.selectedTestStatus.className = `test-status status-${status}`;
            elements.selectedTestStatusText.textContent = formatStatus(status);
            elements.selectedTestStatus.style.display = "inline-flex";
        }

        // 3. Error Drawer (only if status is "failed")
        const rawError = testElement.dataset.currentError;
        const parsedError =
            status === "failed" && rawError ? JSON.parse(rawError) : null;
        this.renderHeaderError(parsedError);
    },

    renderTestParameters(testData) {
        // console.log(testData);

        const testId = String(testData.Test_ID).trim();
        const headerEl = document.getElementById("selected-test-info");

        if (headerEl) headerEl.dataset.activeTestId = testId;

        elements.selectedTestID.textContent = `${testData.Test_ID}`;
        elements.selectedTestName.textContent = `${testData.Title}`;

        // Find matching DOM test row to pull its live status, group, and error
        const matchingTestEl = Array.from(
            document.querySelectorAll(".test"),
        ).find((el) => el.textContent.includes(testId));
        this.syncSelectedTestHeader(matchingTestEl);

        // Display the selected test ID and title
        elements.selectedTestName.textContent = `${testData.Title}`;
        // elements.selectedTestStatus.style.display = "none";
        // elements.testStatus.style.display = "";
        // console.log(elements.selectedTestName);

        // 1. Identify the column containing your JSON payload
        const paramColumnName = "Parameters"; // Change to "TestData" if your Excel header is named TestData
        const rawJson = testData[paramColumnName];

        // Reset error state
        elements.jsonError.style.display = "none";
        elements.jsonError.textContent = "";
        elements.jsonTextArea.style.borderColor = "";
        if (elements.driverSelect) elements.driverSelect.value = "";

        // 2. Handle empty parameters for the selected test case
        if (!rawJson || String(rawJson).trim() === "") {
            elements.parametersCount.textContent = "0 Parameters";
            elements.jsonTextArea.value = "";
            elements.jsonTextArea.placeholder =
                "No parameters available for this test case.";
            elements.saveParameterBtn.disabled = false;
            this.bindEditorEvents(testData, paramColumnName);
            return;
        }

        const setDriverSelectVisible = (isVisible) => {
            if (!elements.driverSelect) return;

            // If you have a wrapper/label around the select (e.g., elements.driverSelectGroup), toggle that instead
            // elements.selectWrapper.style.display = isVisible ? "" : "none";
            elements.driverSelect.disabled = !isVisible;

            if (!isVisible) {
                elements.driverSelect.value = "";
            }
        };

        // 3. Decode HTML entities (&apos;) and pretty-print the JSON
        let formattedJson = String(rawJson);
        let keyCount = 0;

        try {
            const cleaned = formattedJson
                .replace(/&apos;/g, "'")
                .replace(/&quot;/g, '"')
                .replace(/[\u201C\u201D]/g, '"');
            const parsed = JSON.parse(cleaned);
            formattedJson = JSON.stringify(parsed, null, 2);
            keyCount = Object.keys(parsed).length;

            // Match driver type from JSON (e.g., driverType / DriverType) or Excel column (testData.DriverType)
            const detectedDriver = String(
                parsed.driverType ||
                    parsed.driverType ||
                    parsed.driverName ||
                    testData.DriverType ||
                    "",
            ).trim();

            if (elements.driverSelect && getDriverTemplate(detectedDriver)) {
                setDriverSelectVisible(true);
                elements.driverSelect.value = detectedDriver.toUpperCase();
            } else {
                setDriverSelectVisible(false);
            }
        } catch (err) {
            console.warn("Invalid JSON in Excel cell, showing raw text:", err);
            elements.jsonError.textContent = `Warning: Invalid JSON in Excel (${err.message})`;
            elements.jsonError.style.display = "block";
        }

        // 4. Update the counter and assign the formatted JSON directly to your existing textarea
        elements.parametersCount.textContent = `${keyCount} Parameters`;
        elements.jsonTextArea.value = formattedJson;

        // 5. Bind Format, Validation, and Save & Run actions for this specific testData row
        this.bindEditorEvents(testData, paramColumnName);
    },

    bindEditorEvents(testData, paramColumnName) {
        const formatBtn = document.getElementById("format-json-btn");

        const validateJson = () => {
            if (!elements.jsonTextArea.value.trim()) {
                elements.jsonError.style.display = "none";
                elements.jsonTextArea.style.borderColor = "";
                elements.saveParameterBtn.disabled = false;
                return true;
            }
            try {
                JSON.parse(elements.jsonTextArea.value);
                elements.jsonError.style.display = "none";
                elements.jsonTextArea.style.borderColor = "#4caf50";
                elements.saveParameterBtn.disabled = false;
                return true;
            } catch (err) {
                elements.jsonError.textContent = `Invalid JSON: ${err.message}`;
                elements.jsonError.style.display = "block";
                elements.jsonTextArea.style.borderColor = "#d32f2f";
                elements.saveParameterBtn.disabled = true;
                return false;
            }
        };

        if (elements.driverSelect) {
            elements.driverSelect.onchange = async (e) => {
                const selectedDriver = e.target.value;
                if (!selectedDriver) return;

                try {
                    elements.jsonError.style.display = "none";
                    elements.jsonTextArea.value = "Loading template...";

                    const templateType = testData.Test_ID.includes("VAR")
                        ? "variables"
                        : "connection";
                    // console.log(templateType);

                    const template = await electronBridge.getDriverTemplate(
                        selectedDriver,
                        templateType,
                    );
                    // console.log(template);

                    elements.jsonTextArea.value = JSON.stringify(
                        template,
                        null,
                        2,
                    );
                    validateJson();
                } catch (err) {
                    console.error("Failed to fetch driver template:", err);
                    elements.jsonTextArea.value = "";
                    elements.jsonError.textContent = `Template Error: ${err.message}`;
                    elements.jsonError.style.display = "block";
                }
            };
        }

        // Use .oninput / .onclick so switching test cases overwrites old handlers instead of stacking them
        elements.jsonTextArea.oninput = validateJson;

        formatBtn.onclick = async () => {
            if (validateJson() && elements.jsonTextArea.value.trim()) {
                const parsed = JSON.parse(elements.jsonTextArea.value);
                elements.jsonTextArea.value = JSON.stringify(parsed, null, 2);
            }
        };

        elements.saveParameterBtn.onclick = async () => {
            if (!validateJson()) return;

            // Compact multi-line JSON back into a single-line string for Excel
            const minifiedJson = elements.jsonTextArea.value.trim()
                ? JSON.stringify(JSON.parse(elements.jsonTextArea.value))
                : "";

            // Update the row in memory
            testData[paramColumnName] = minifiedJson;

            try {
                elements.saveParameterBtn.disabled = true;
                // elements.saveParameterBtn.textContent = "Saving & Running...";

                // 1. Save updated excelRows back to your Excel sheet
                await electronBridge.writeExcelSheet(
                    "MetrixHub Test Cases",
                    excelRows,
                );

                // 2. Trigger Playwright for this specific Test_ID
                // await window.electronAPI.runPlaywrightTest(testData.Test_ID);
            } catch (error) {
                console.error("Failed to save or run test:", error);
                elements.jsonError.textContent = `Error: ${error.message}`;
                elements.jsonError.style.display = "block";
            } finally {
                elements.saveParameterBtn.disabled = false;
                // elements.saveParameterBtn.textContent =
                //     "Save to Excel & Run Test";
            }
        };
    },

    createParameterForm(columns, matchedTest) {
        elements.parametersContainer.innerHTML = "";

        // Exclude identification columns
        const excludedColumns = ["TestCaseID", "TestCase"];

        const parameterColumns = columns.filter(
            (column) => !excludedColumns.includes(column),
        );

        parameterColumns.forEach((column) => {
            const row = document.createElement("tr");

            const nameCell = document.createElement("td");
            nameCell.textContent = column;

            const valueCell = document.createElement("td");
            const input = document.createElement("input");

            input.type = "text";
            input.placeholder = `Enter ${column}`;
            input.dataset.parameter = column;

            // Populate value from matching Excel row
            input.value = matchedTest[column] ?? "";

            valueCell.appendChild(input);

            const descriptionCell = document.createElement("td");
            descriptionCell.textContent = "-";

            const actionCell = document.createElement("td");
            actionCell.textContent = "-";

            row.append(nameCell, valueCell, descriptionCell, actionCell);

            elements.parametersContainer.appendChild(row);
        });

        elements.parametersCount.textContent = `${parameterColumns.length} Parameters`;
        elements.selectedTestName.textContent = `${matchedTest.Test_ID}: ${matchedTest.Title}`;
    },

    resetParametersView() {
        elements.selectedTestID.textContent = "Selected Test Case";
        elements.selectedTestName.textContent = "No test case selected";
        elements.selectedTestStatus.style.display = "none";

        const headerEl = document.getElementById("selected-test-info");
        if (headerEl) delete headerEl.dataset.activeTestId;
        this.syncSelectedTestHeader(null);
        elements.parametersCount.textContent = "0 Parameters";

        // Reset the parameters table back to the empty state
        // elements.parametersContainer.innerHTML = `
        //     <tr class="parameters-empty">
        //         <td colspan="4">Select a test case to view its parameters.</td>
        //     </tr>
        // `;

        // Clear the JSON textarea and hide any active error banners
        elements.driverSelect.disabled = true;
        elements.driverSelect.onchange = null;
        if (elements.jsonTextArea) {
            elements.jsonTextArea.value = "";
            elements.jsonTextArea.style.borderColor = "";
        }
        if (elements.jsonError) {
            elements.jsonError.textContent = "";
            elements.jsonError.style.display = "none";
        }
    },

    // loadParametersForTest(testCaseId) {
    //     const matchedTest = excelRows.find(
    //         (row) => String(row.Test_ID).trim() === String(testCaseId).trim(),
    //     );

    //     if (!matchedTest) {
    //         console.warn(`No Excel data found for TestCaseID: ${testCaseId}`);
    //         // elements.testStatus.style.display = "none";
    //         elements.selectedTestID.textContent = "Selected Test Case";
    //         elements.selectedTestName.textContent =
    //             "No matching test case found";
    //         elements.selectedTestStatus.style.display = "none";

    //         // elements.parametersContainer.innerHTML = `
    //         //     <tr class="parameters-empty">
    //         //         <td colspan="4">No parameters found for this test case.</td>
    //         //     </tr>
    //         // `;

    //         elements.parametersCount.textContent = "0 Parameters";
    //         elements.jsonTextArea.value =
    //             "No parameters found for this test case.";
    //         elements.jsonError.textContent =
    //             "No parameters found for this test case.";
    //         elements.jsonError.style.display = "none";

    //         return;
    //     }

    //     this.renderTestParameters(matchedTest);
    //     // this.createParameterForm(excelColumns, matchedTest);
    // },

    loadParametersForTest(testCaseId, fallbackTestInfo = null) {
        const cleanId = String(testCaseId || "").trim();
        const matchedTest = excelRows.find(
            (row) => String(row.Test_ID).trim() === cleanId,
        );

        if (!matchedTest) {
            console.warn(`No Excel data found for TestCaseID: ${cleanId}`);

            // 1. Set activeTestId on header so live run updates stay synced
            const headerEl = document.getElementById("selected-test-info");
            if (headerEl) headerEl.dataset.activeTestId = cleanId;

            // 2. Look up the test in window.discoveredTests using `testCaseId` ("002")
            let discoveredTest = fallbackTestInfo;
            if (!discoveredTest && Array.isArray(window.discoveredTests)) {
                for (const group of window.discoveredTests) {
                    const found = (group.tests || []).find(
                        (t) => String(t.testCaseId || "").trim() === cleanId,
                    );
                    if (found) {
                        discoveredTest = found;
                        break;
                    }
                }
            }

            // 3. Populate ID & Title
            elements.selectedTestID.textContent =
                cleanId || "Selected Test Case";
            elements.selectedTestName.textContent =
                discoveredTest?.title || "No matching test case found";

            // 4. Use your existing syncSelectedTestHeader() so status text & badge styling match 100%
            const matchingTestEl = Array.from(
                document.querySelectorAll(".test"),
            ).find((el) => el.textContent.includes(cleanId));
            this.syncSelectedTestHeader(matchingTestEl);

            // 5. Disable/reset driver dropdown & parameter editor
            if (elements.driverSelect) {
                elements.driverSelect.disabled = true;
                elements.driverSelect.value = "";
            }

            elements.parametersCount.textContent = "0 Parameters";
            elements.jsonTextArea.value =
                "No parameters found for this test case.";
            elements.jsonError.textContent =
                "No parameters found for this test case.";
            elements.jsonError.style.display = "none";

            return;
        }

        this.renderTestParameters(matchedTest);
    },
    /**
     * Creates an individual HTML test component card and appends it to its parent container.
     * @param {PlaywrightTest} test
     * @param {number} testIndex
     * @param {HTMLElement} container
     * @param {number} groupIndex
     */
    createTestElement(test, testIndex, container, groupIndex) {
        const div = document.createElement("div");
        div.className = "test";
        div.dataset.groupIndex = groupIndex;
        div.dataset.testIndex = testIndex;
        div.dataset.testId = test.id;

        div.dataset.searchText =
            `${test.title || ""} ${test.file || ""} ${test.line || ""}`
                .toLowerCase()
                .trim();

        div.innerHTML = `
            <div class="test-main">
                <input type="checkbox" class="test-checkbox" data-group-index="${groupIndex}" data-test-index="${testIndex}">
                <div class="test-info">
                    <span class="test-title" title="${escapeHtml(test.title)}">${escapeHtml(test.title)}</span>
                </div>
            </div>
        `;
        // <div class="test-status status-not-run">
        //     <span class="status-badge">
        //         <span class="status-text">Not Run</span>
        //     </span>
        // </div>;

        container.appendChild(div);

        const normalizedId = test.id.replace(/\\/g, "/");
        testElementCache.set(normalizedId, div);

        if (window.discoveredTests && window.discoveredTests[groupIndex]) {
            const groupTitle = window.discoveredTests[groupIndex].title;
            const currentGroupData = testGroupCache.get(groupTitle);
            if (currentGroupData) {
                currentGroupData.tests.push(div);
            }
        }

        const testCheckbox = div.querySelector(".test-checkbox");

        testCheckbox.addEventListener("change", (event) => {
            if (event.target.checked) {
                const testCaseId = test.title.split(":")[0].trim();

                this.loadParametersForTest(testCaseId, test);
            } else {
                this.resetParametersView();
            }
        });
    },

    /**
     * Generates an in-memory DOM layout structure representing a single Test Group.
     * @param {PlaywrightTestGroup} group
     * @param {number} groupIndex
     * @param {DocumentFragment|HTMLElement} parentFragment
     */
    createTestGroupElement(group, groupIndex, parentFragment) {
        const groupElement = document.createElement("div");
        groupElement.className = "test-group";
        groupElement.innerHTML = `
            <div class="test-group-header">
                <input type="checkbox" class="group-checkbox">
                <span class="test-group-title">${escapeHtml(group.title)}</span>
                <span class="test-group-count">(${group.tests.length})</span>
                <button class="collapse-button" title="Collapse group"><span class="chevron"></span></button>
            </div>
            <div class="group-tests"></div>
        `;

        const header = groupElement.querySelector(".test-group-header");
        const groupCheckbox = groupElement.querySelector(".group-checkbox");
        const collapseButton = groupElement.querySelector(".collapse-button");
        const groupTests = groupElement.querySelector(".group-tests");
        const groupSearchText = [group.title || "", group.name || ""]
            .join(" ")
            .toLowerCase()
            .trim();

        testGroupCache.set(group.title, {
            element: groupElement,
            container: groupTests,
            btn: collapseButton,
            checkbox: groupCheckbox,
            tests: [],
            searchGroup: groupSearchText,
        });

        group.tests.forEach((test, testIndex) => {
            this.createTestElement(test, testIndex, groupTests, groupIndex);
        });

        header.addEventListener("click", (event) => {
            if (event.target === groupCheckbox) return;

            const isCollapsed = groupTests.style.display === "none";
            groupTests.style.display = isCollapsed ? "" : "none";
            collapseButton.classList.toggle("collapsed", !isCollapsed);
            collapseButton.title = isCollapsed
                ? "Collapse group"
                : "Expand group";
        });

        // Select/Deselect Entire Group
        groupCheckbox.addEventListener("change", () => {
            const isChecked = groupCheckbox.checked;
            const checkboxes = groupTests.querySelectorAll(".test-checkbox");

            for (let i = 0; i < checkboxes.length; i++) {
                checkboxes[i].checked = isChecked;
            }
        });

        // Dynamic Group Checkbox State (Checked / Indeterminate)
        groupTests.addEventListener("change", () => {
            const checkboxes = groupTests.querySelectorAll(".test-checkbox");
            let checkedCount = 0;

            for (let i = 0; i < checkboxes.length; i++) {
                if (checkboxes[i].checked) checkedCount++;
            }

            groupCheckbox.checked = checkedCount === checkboxes.length;
            groupCheckbox.indeterminate =
                checkedCount > 0 && checkedCount < checkboxes.length;
        });

        parentFragment.appendChild(groupElement);
    },

    /**
     * Asynchronously fetches and renders the complete suite of tests.
     * @param {string} [selectedWebsite=""]
     * @returns {Promise<void>}
     */
    async loadTests(selectedWebsite = "") {
        if (!elements.testsContainer) return;

        elements.testsContainer.innerHTML =
            '<div class="empty">Loading tests...</div>';

        try {
            const result = await electronBridge.listTests(selectedWebsite);

            if (!result.success) {
                elements.testsContainer.innerHTML = `
                    <div class="empty">
                        Failed to load tests: ${escapeHtml(result.error)}
                    </div>`;
                return;
            }

            testElementCache.clear();
            testGroupCache.clear();

            window.discoveredTests = result.tests;

            let totalTests = 0;
            const totalGroups = result.tests.length;

            for (let i = 0; i < totalGroups; i++) {
                totalTests += result.tests[i].tests.length;
            }

            if (elements.testCount) {
                elements.testCount.textContent = `${totalTests} tests`;
                elements.totalTests.textContent = `${totalTests}`;
            }

            if (totalGroups === 0) {
                elements.testsContainer.innerHTML =
                    '<div class="empty">No Playwright tests found.</div>';
                return;
            }

            const fragment = document.createDocumentFragment();

            result.tests.forEach((group, groupIndex) => {
                this.createTestGroupElement(group, groupIndex, fragment);
            });

            elements.testsContainer.innerHTML = "";
            elements.testsContainer.appendChild(fragment);
        } catch (error) {
            elements.testsContainer.innerHTML = `
                <div class="empty">
                    Error loading tests: ${escapeHtml(error.message)}
                </div>`;
        }
    },

    /**
     * Renders matching result count inside search layout.
     * @param {string} query
     * @param {number} matchedCount
     */
    updateSearchCount(query, matchedCount) {
        if (!elements.searchResultCount) return;

        if (!query) {
            elements.searchResultCount.textContent = "";
            return;
        }

        elements.searchResultCount.textContent = `${matchedCount} ${
            matchedCount === 1 ? "result" : "results"
        }`;
    },

    /**
     * Live filters tests and test suites based on user search string.
     * Uses in-memory cache to eliminate layout thrashing.
     * @param {string} searchTerm
     */
    filterTests(searchTerm) {
        const query = searchTerm.trim().toLowerCase();
        const isQueryEmpty = query === "";
        let matchedCount = 0;

        // Pass 1: Filter individual tests from memory cache
        testElementCache.forEach((testElement) => {
            const searchText = testElement.dataset.searchText || "";
            const matches = isQueryEmpty || searchText.includes(query);

            testElement.style.display = matches ? "" : "none";
            if (matches) matchedCount++;
        });

        // Pass 2: Evaluate parent group visibilities
        testGroupCache.forEach((groupData) => {
            const groupSearchText = groupData.searchGroup || "";
            const groupMatches =
                isQueryEmpty || groupSearchText.includes(query);
            const childTests = groupData.tests;
            const totalChildren = childTests.length;

            if (groupMatches && !isQueryEmpty) {
                groupData.element.style.display = "";
                groupData.container.style.display = "";
                groupData.btn.classList.remove("collapsed");
                groupData.btn.title = "Collapse group";

                childTests.forEach((testElement) => {
                    if (testElement.style.display === "none") {
                        testElement.style.display = "";
                        matchedCount++;
                    }
                });
                return;
            }

            let hasVisibleTests = false;
            for (let i = 0; i < totalChildren; i++) {
                if (childTests[i].style.display !== "none") {
                    hasVisibleTests = true;
                    break;
                }
            }

            groupData.element.style.display = hasVisibleTests ? "" : "none";

            if (!isQueryEmpty && hasVisibleTests) {
                groupData.container.style.display = "";
                groupData.btn.classList.remove("collapsed");
                groupData.btn.title = "Collapse group";
            }
        });

        this.updateSearchCount(query, matchedCount);
    },

    initEventListeners() {
        if (elements.settingsForm) {
            elements.settingsForm.addEventListener("submit", async (e) => {
                e.preventDefault();

                const config = {
                    username: elements.userInput.value.trim(),
                    password: elements.passwordInput.value,
                    apiUrl: elements.apiUrlInput.value.trim(),
                };

                try {
                    await electronBridge.setApiConfig(config);
                    if (elements.modal) {
                        elements.modal.close();
                        this.resetParametersView();
                    }

                    await this.loadTests(this.getSelectedFolder());
                    this.handleSearchReset();

                    // console.log(config);
                    // console.log("API configuration updated!");
                } catch (err) {
                    console.error("Failed to save API configuration:", err);
                }
            });
        }

        if (elements.sameServerToggle) {
            elements.sameServerToggle.addEventListener("change", () => {
                // Clear manual API URL when switching off same-server mode so user can type fresh
                if (!elements.sameServerToggle.checked) {
                    elements.apiUrlInput.value = "";
                }
                this.syncApiUrl();
            });
        }

        if (elements.urlInput) {
            elements.urlInput.addEventListener("input", this.syncApiUrl);
        }

        if (elements.apiPortInput) {
            elements.apiPortInput.addEventListener("input", this.syncApiUrl);
        }

        if (elements.websiteDropdown) {
            elements.websiteDropdown.addEventListener("change", (event) => {
                selectedWebsiteFolder = event.target.value;
            });
        }

        if (elements.showBtn && elements.modal) {
            elements.showBtn.addEventListener("click", () => {
                elements.modal.showModal();
            });
        }

        if (elements.closeBtn && elements.modal) {
            elements.closeBtn.addEventListener("click", () => {
                elements.modal.close();
            });
        }

        if (elements.togglePasswordBtn && elements.passwordInput) {
            elements.togglePasswordBtn.addEventListener("click", () => {
                const isShowing = elements.passwordInput.type === "text";

                elements.passwordInput.type = isShowing ? "password" : "text";
                elements.togglePasswordBtn.setAttribute(
                    "data-visible",
                    (!isShowing).toString(),
                );
                elements.togglePasswordBtn.title = isShowing
                    ? "Show password"
                    : "Hide password";
            });
        }

        if (elements.workspaceTabs) {
            elements.workspaceTabs.forEach((tab) => {
                tab.addEventListener("click", () => {
                    const selectedTab = tab.dataset.tab;

                    // Update active tab
                    elements.workspaceTabs.forEach((item) => {
                        item.classList.toggle("active", item === tab);
                    });

                    // Update active panel
                    elements.workspacePanels.forEach((panel) => {
                        panel.classList.toggle(
                            "active",
                            panel.id === `${selectedTab}-panel`,
                        );
                    });
                });
            });
        }

        if (elements.searchInput) {
            elements.searchInput.addEventListener("input", () => {
                this.filterTests(elements.searchInput.value);
            });
        }

        if (elements.clearSearchButton) {
            elements.clearSearchButton.addEventListener("click", () => {
                this.handleSearchReset();
                elements.searchInput?.focus();
            });
        }

        if (elements.expandAllButton) {
            elements.expandAllButton.addEventListener("click", () => {
                const groups = testGroupCache.values();

                // If any group is expanded, collapse all.
                // Otherwise, expand all.
                const shouldCollapse = [...groups].some(
                    (group) => group.container.style.display !== "none",
                );

                testGroupCache.forEach((group) => {
                    group.container.style.display = shouldCollapse
                        ? "none"
                        : "";
                    group.btn.classList.toggle("collapsed", shouldCollapse);
                    group.btn.title = shouldCollapse
                        ? "Expand group"
                        : "Collapse group";
                });

                elements.expandAllButton.classList.toggle(
                    "collapsed",
                    shouldCollapse,
                );

                elements.expandAllButton.setAttribute(
                    "data-tooltip",
                    shouldCollapse ? "Expand all" : "Collapse all",
                );
            });
        }

        if (elements.toggleAllBtn) {
            elements.toggleAllBtn.addEventListener("click", () => {
                let allFullyChecked = true;
                let anyGroupFound = false;

                testGroupCache.forEach((groupData) => {
                    const checkbox = groupData.checkbox;
                    if (checkbox) {
                        anyGroupFound = true;
                        if (!checkbox.checked || checkbox.indeterminate) {
                            allFullyChecked = false;
                        }
                    }
                });

                const targetState = anyGroupFound ? !allFullyChecked : true;

                testGroupCache.forEach((groupData) => {
                    const groupCheckbox = groupData.checkbox;
                    if (groupCheckbox) {
                        if (
                            groupCheckbox.checked !== targetState ||
                            groupCheckbox.indeterminate
                        ) {
                            groupCheckbox.checked = targetState;
                            groupCheckbox.indeterminate = false;
                            groupCheckbox.dispatchEvent(new Event("change"));
                        }
                    }
                });

                elements.toggleAllBtn.setAttribute(
                    "data-visible",
                    targetState.toString(),
                );
                elements.toggleAllBtn.setAttribute(
                    "data-tooltip",
                    targetState ? "Clear All" : "Select All",
                );
            });
        }

        if (elements.runBtn) {
            elements.runBtn.addEventListener("click", async () => {
                const checked = Array.from(
                    document.querySelectorAll(".test-checkbox:checked"),
                );

                if (checked.length === 0) {
                    alert("Please select at least one test.");
                    return;
                }

                const userInputUrl = (elements.urlInput?.value || "").trim();
                const userApiInputUrl = (
                    elements.apiUrlInput?.value || ""
                ).trim();
                const usernameInput = (elements.userInput?.value || "").trim();
                const passwordInput = (
                    elements.passwordInput?.value || ""
                ).trim();

                try {
                    const parsed = new URL(userInputUrl);
                    if (!["http:", "https:"].includes(parsed.protocol)) {
                        throw new Error();
                    }
                } catch {
                    alert("Please enter a valid HTTP or HTTPS URL.");
                    return;
                }

                elements.runStatus.textContent = `Starting ${checked.length} tests...`;
                elements.executeStatus.textContent = `Starting ${checked.length} tests...`;

                const selectedTests = checked.map((checkbox) => {
                    const groupIndex = Number(checkbox.dataset.groupIndex);
                    const testIndex = Number(checkbox.dataset.testIndex);
                    const group = window.discoveredTests[groupIndex];

                    if (!group) {
                        throw new Error(`Test group not found: ${groupIndex}`);
                    }

                    const test = group.tests[testIndex];
                    if (!test) {
                        throw new Error(
                            `Test not found: group ${groupIndex}, test ${testIndex}`,
                        );
                    }

                    return `${test.file}:${test.line}:${test.column}`;
                });

                this.setRunningState(true);

                try {
                    const result = await electronBridge.runTests(
                        selectedTests,
                        userInputUrl,
                        userApiInputUrl,
                        { username: usernameInput, password: passwordInput },
                    );

                    if (!result.success) {
                        elements.runStatus.textContent =
                            result.message || "Failed to start tests";
                        elements.executeStatus.textContent =
                            result.message || "Failed to start tests";
                        this.setRunningState(false);
                    }
                } catch (error) {
                    console.error("Test execution failed:", error);
                    elements.runStatus.textContent = error.message;
                    elements.executeStatus.textContent = error.message;
                    this.setRunningState(false);
                }
            });
        }

        if (elements.stopBtn) {
            elements.stopBtn.addEventListener("click", async () => {
                await electronBridge.stopTests();
            });
        }

        if (elements.reportBtn) {
            elements.reportBtn.addEventListener("click", async () => {
                await electronBridge.showPlaywrightReport();
            });
        }
    },

    bridgeListeners() {
        if (!electronBridge) return;

        electronBridge.onPlaywrightEvent((event) => {
            switch (event.type) {
                case "run-started":
                    elements.runStatus.textContent = `Running ${event.total} tests...`;
                    elements.executeStatus.textContent = `Running ${event.total} tests...`;
                    break;

                case "test-started":
                    this.updateTestStatus(event.test, "running");
                    break;

                case "test-finished":
                    this.updateTestStatus(
                        event.test,
                        event.result.status,
                        event.result?.error,
                    );
                    break;

                case "run-finished":
                    if (event.status === "interrupted") {
                        elements.runStatus.textContent =
                            "Execution Stopped: Canceled by user.";
                        elements.executeStatus.textContent =
                            "Execution Stopped: Canceled by user.";
                        this.resetRunningTestsToStopped();
                    } else if (event.status === "passed") {
                        elements.runStatus.textContent =
                            "All selected tests passed.";
                        elements.executeStatus.textContent =
                            "All selected tests passed.";
                    } else {
                        elements.runStatus.textContent = "Some tests failed.";
                        elements.executeStatus.textContent =
                            "Some tests failed.";
                    }

                    this.setRunningState(false);
                    if (elements.reportBtn) {
                        elements.reportBtn.disabled = false;
                    }
                    break;
            }
        });

        electronBridge.onOutput?.((data) => {
            console.log("[Playwright]", data);
        });

        electronBridge.onFinished((resultPayload) => {
            const { code, interrupted } = resultPayload;

            if (interrupted) {
                elements.runStatus.textContent =
                    "Execution Stopped: Canceled by user.";
                elements.executeStatus.textContent =
                    "Execution Stopped: Canceled by user.";
                this.resetRunningTestsToStopped();
                return;
            }

            if (code === 0) {
                elements.runStatus.textContent = "All selected tests passed.";
                elements.executeStatus.textContent =
                    "All selected tests passed.";
            } else {
                elements.runStatus.textContent = "Some tests failed.";
                elements.executeStatus.textContent = "Some tests failed.";
            }
        });

        electronBridge.onRepositoryError?.((errorMsg) => {
            console.error("[Repository Error]", errorMsg);
            if (elements.runStatus) {
                elements.runStatus.textContent = `Repository Error: ${errorMsg}`;
            }
            if (elements.executeStatus) {
                elements.executeStatus.textContent = `Repository Error: ${errorMsg}`;
            }
        });
    },
};
