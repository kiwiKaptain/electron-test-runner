/**
 * @property {string} baseUrl
 * @property {string} defaultUser
 * @property {string} defaultPassword
 * @property {() => Promise<any>} ping
 * @property {(websiteFolder: string) => Promise<any>} listTests
 * @property {(tests: any[], userInputUrl: string, credentials: any) => Promise<any>} runTests
 * @property {() => Promise<any>} stopTests
 * @property {() => Promise<any>} showPlaywrightReport
 * @property {() => void} openInputDialog
 * @property {(data: any) => void} sendData
 * @property {(callback: (...args: any[]) => void) => void} onPlaywrightEvent
 * @property {(callback: (...args: any[]) => void) => void} onOutput
 * @property {(callback: (...args: any[]) => void) => void} onTestStatus
 * @property {(callback: (...args: any[]) => void) => void} onFinished
 */

/**
 * @typedef {Object} PlaywrightTest
 * @property {string} id - The unique identifier/path of the individual test.
 * @property {string} title - The descriptive title of the test case.
 * @property {string} [file] - The source file path where the test resides.
 * @property {number|string} [line] - The line number of the test in the source file.
 */

/**
 * @typedef {Object} PlaywrightTestGroup
 * @property {string} title - The title of the describe block or group folder.
 * @property {PlaywrightTest[]} tests - An array of individual tests belonging to this group.
 */

/**
 * @typedef {Object} ElectronListTestsResult
 * @property {boolean} success - Whether the file/test discovery operation succeeded.
 * @property {PlaywrightTestGroup[]} tests - The collection of grouped test definitions.
 * @property {string} [error] - The error message string if the discovery operation failed.
 */

/** @type {any} */
const electronBridge = window["electronAPI"];

const elements = {
    // App Layout & Status Elements
    testsContainer: document.getElementById("tests-container"),
    testCount: document.getElementById("test-count"),
    runStatus: document.getElementById("run-status"),

    // Search & Filtering Components
    searchInput: document.getElementById("test-search"),
    clearSearchButton: document.getElementById("clear-search"),
    searchResultCount: document.getElementById("search-result-count"),

    // Consolidated Toolbar Action Elements
    toggleAllBtn: document.getElementById("toggleAll"),
    selectIcon: document.getElementById("selectIcon"),
    runBtn: document.getElementById("run"),
    stopBtn: document.getElementById("stop"),
    reportBtn: document.getElementById("report"),

    // Settings Modal Overlay & Form Shell
    formFields: document.getElementById("form-fields"),

    // Credentials & Form Input Controls
    userInput: document.getElementById("modalUser"),
    urlInput: document.getElementById("baseUrlInput"),
    passwordInput: document.getElementById("modalPassword"),
    togglePasswordBtn: document.getElementById("togglePassword"),
    websiteDropdown: document.getElementById("modalWebsite"),
};

/** @type {Map<string, HTMLElement>} */
const testElementCache = new Map();

/** @type {Map<string, { element: HTMLElement, tests: HTMLElement[], container: HTMLElement, btn: HTMLElement, searchGroup: HTMLElement }> } */
const testGroupCache = new Map();

let selectedWebsiteFolder = "";
window.discoveredTests = [];

/** @type {Record<string | null, string>} */
const STATUS_CONVERSION_MAP = {
    passed: "passed",
    failed: "failed",
    timedOut: "failed",
    skipped: "skipped",
    interrupted: "stopped",
    running: "running",
    null: "stopped", // Handles the string "null" safely
    [null]: "stopped", // Handles the primitive null safely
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
 * Normalizes raw reporter state variations down to explicit application system states.
 *
 * @param {string | null} status - The raw state variant string coming from your Playwright runner.
 * @returns {string} The matching normalized state class string (e.g., "passed", "failed", "stopped", "running", "not-run").
 */
function convertStatus(status) {
    return STATUS_CONVERSION_MAP[status] ?? "not-run";
}

/**
 * Transforms normalized internal system state values into human-readable label strings.
 *
 * @param {string} status - A clean normalized system state string.
 * @returns {string} The text to show inside the user interface badge component.
 */
function formatStatus(status) {
    return STATUS_FORMAT_MAP[status] ?? status;
}

/**
 * Sanitizes raw string data to prevent HTML structural inject distortions.
 * Uses a single-pass regex replacement cache for high-performance string cleaning.
 *
 * @param {any} value - The raw string or input value from your test reporter.
 * @returns {string} The safely escaped string representation.
 */
function escapeHtml(value) {
    if (value === null || value === undefined) return "";

    // Executes a single high-performance regex replacement pass
    return String(value).replace(/[&<>"']/g, (match) => HTML_ESCAPE_MAP[match]);
}

export const ui = {
    getSelectedFolder() {
        return selectedWebsiteFolder;
    },
    /**
     * Hydrates configuration inputs with baseline environment variables from Electron.
     * @returns {void}
     */
    initializeDefaultCredentials() {
        if (!electronBridge) return;
        if (elements.urlInput)
            elements.urlInput.value = electronBridge.baseUrl ?? "";
        if (elements.userInput)
            elements.userInput.value = electronBridge.defaultUser ?? "";
        if (elements.passwordInput)
            elements.passwordInput.value = electronBridge.defaultPassword ?? "";
    },

    handleSearchReset() {
        elements.searchInput.value = "";
        this.filterTests("");
    },

    /**
     * Toggles the disabled state of the user interface elements based on the application's running state.
     *
     * This function disables or enables toolbar buttons, input fields, and checkboxes within cached test groups
     * to prevent user interaction while a test process is actively executing.
     *
     * @param {boolean} isRunning - True if the application is currently running, false otherwise.
     */
    setRunningState(isRunning) {
        const buttons = document.querySelectorAll(
            ".toolbar .btn:not(.stop-button):not(.settings-button)",
        );

        buttons.forEach((button) => {
            button.disabled = isRunning;
        });

        elements.stopBtn.disabled = !isRunning;
        elements.searchInput.disabled = isRunning;
        elements.formFields.disabled = isRunning;

        if (typeof testGroupCache !== "undefined") {
            testGroupCache.forEach((groupData) => {
                const groupCheckbox =
                    groupData.element.querySelector(".group-checkbox");
                if (groupCheckbox) {
                    groupCheckbox.disabled = isRunning;
                }

                const childCheckboxes =
                    groupData.element.querySelectorAll(".test-checkbox");
                childCheckboxes.forEach((childCheckbox) => {
                    childCheckbox.disabled = isRunning;
                });
            });
        }
    },

    /**
     * Updates the visual DOM status representation of an individual test card.
     * @param {object} test - The raw test information object from your reporter
     * @param {string|null} status - The raw incoming state value
     */
    updateTestStatus(test, status) {
        const convertedStatus = convertStatus(status);
        const incomingId = test.id.replace(/\\/g, "/");

        // 1. Try an exact query selector match first
        let testElement = elements.testsContainer.querySelector(
            `.test[data-test-id="${CSS.escape(incomingId)}"]`,
        );

        // 2. Fallback: High-performance dataset match bypassing deep DOM queries
        if (!testElement) {
            const allTestElements =
                elements.testsContainer.querySelectorAll(".test");

            for (let i = 0; i < allTestElements.length; i++) {
                const el = allTestElements[i];
                // Access attribute strings directly rather than executing layout-heavy dataset tasks
                const rawDomId = el.getAttribute("data-test-id") || "";
                const domId = rawDomId.replace(/\\/g, "/");

                if (incomingId.endsWith(domId) || domId.endsWith(incomingId)) {
                    testElement = el;
                    break; // Exit early once found!
                }
            }
        }

        if (!testElement) {
            console.warn(
                "Could not find test element for incoming reporter ID:",
                test.id,
            );
            return;
        }

        // 3. Update the targeted DOM node elements
        const statusElement = testElement.querySelector(".test-status");
        const statusText = testElement.querySelector(".status-text");

        if (!statusElement || !statusText) {
            console.warn(
                "Status element components missing inside DOM for:",
                test.id,
            );
            return;
        }

        // FIX: Using the uniform convertedStatus ensures your CSS matches flawlessly
        statusElement.className = `test-status status-${convertedStatus}`;
        statusText.textContent = formatStatus(convertedStatus);
    },

    /**
     * Creates an individual HTML test component card and appends it to its parent container.
     *
     * @param {PlaywrightTest} test - The targeted individual test configuration data.
     * @param {number} testIndex - The sequential identifier index for this specific test element.
     * @param {HTMLElement} container - The wrapper element where this single card will be drawn.
     * @param {number} groupIndex - The reference identifier of the group this card belongs to.
     * @returns {void}
     */
    createTestElement(test, testIndex, container, groupIndex) {
        const div = document.createElement("div");
        div.className = "test";
        div.dataset.groupIndex = groupIndex;
        div.dataset.testIndex = testIndex;
        div.dataset.testId = test.id;

        // Optimize search text assembly into single evaluation
        div.dataset.searchText =
            `${test.title || ""} ${test.file || ""} ${test.line || ""}`
                .toLowerCase()
                .trim();

        div.innerHTML = `
        <input type="checkbox" class="test-checkbox" data-group-index="${groupIndex}" data-test-index="${testIndex}">
        <div class="test-info">
            <span class="test-title">${escapeHtml(test.title)}</span>
        </div>
        <div class="test-status status-not-run">
            <span class="status-badge">
                <span class="status-text">Not Run</span>
            </span>
        </div>
    `;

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
    },

    /**
     * Generates an in-memory DOM layout structure representing a single Test Group.
     * Binds group status checkboxes and collapse click events.
     *
     * @param {PlaywrightTestGroup} group - The individual test group structural object.
     * @param {number} groupIndex - The sequential index matching this group block.
     * @param {DocumentFragment|HTMLElement} parentFragment - The out-of-layout container to append into.
     * @returns {void}
     */
    createTestGroupElement(group, groupIndex, parentFragment) {
        const groupElement = document.createElement("div");
        groupElement.className = "test-group";
        groupElement.innerHTML = `
        <div class="test-group-header">
            <input type="checkbox" class="group-checkbox">
            <span class="test-group-title">${escapeHtml(group.title)}</span>
            <span class="test-group-count">(${group.tests.length})</span>
            <button class="collapse-button" title="Collapse group">▼</button>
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
            collapseButton.textContent = isCollapsed ? "▼" : "▶";
            collapseButton.title = isCollapsed
                ? "Collapse group"
                : "Expand group";
        });

        // Optimized State Management: Select/Deselect Entire Group
        groupCheckbox.addEventListener("change", () => {
            const isChecked = groupCheckbox.checked;
            const checkboxes = groupTests.querySelectorAll(".test-checkbox");

            for (let i = 0; i < checkboxes.length; i++) {
                checkboxes[i].checked = isChecked;
            }
        });

        // Dynamic Group Box Update (Fires cleanly when children state changes)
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
     * Asynchronously fetches, calculates, and renders the complete suite of tests.
     * Manages parent states, displays loaders, and handles core errors.
     *
     * @async
     * @param {string} [selectedWebsite=""] - Optional filter string to scope the test target.
     * @returns {Promise<void>} Resolves when the DOM has completed rendering.
     */
    async loadTests(selectedWebsite = "") {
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

            elements.testCount.textContent = `${totalTests} tests`;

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
     * Renders the descriptive status count values into the search tracking layout node.
     *
     * @param {string} query - The active clean search string text.
     * @param {number} matchedCount - Total quantity of rows successfully discovered.
     * @returns {void}
     */
    updateSearchCount(query, matchedCount) {
        if (!query) {
            elements.searchResultCount.textContent = "";
            return;
        }

        elements.searchResultCount.textContent = `${matchedCount} ${matchedCount === 1 ? "result" : "results"}`;
    },

    /**
     * Live filters tests and test suites based on user search strings.
     * Operates purely out of pre-allocated memory caches for rapid user feedback.
     *
     * @param {string} searchTerm - The input criteria typed by the user.
     * @returns {void}
     */
    filterTests(searchTerm) {
        const query = searchTerm.trim().toLowerCase();
        const isQueryEmpty = query === "";
        let matchedCount = 0;

        // 1. Single Pass: Filter all individual tests directly out of memory cache
        testElementCache.forEach((testElement) => {
            const searchText = testElement.dataset.searchText || "";
            const matches = isQueryEmpty || searchText.includes(query);

            testElement.style.display = matches ? "" : "none";
            if (matches) matchedCount++;
        });

        // 2. Single Pass: Evaluate parent group visibilities from grouped arrays
        testGroupCache.forEach((groupData) => {
            const groupSearchText = groupData.searchGroup || "";
            const groupMatches =
                isQueryEmpty || groupSearchText.includes(query);
            let hasVisibleTests = false;
            const childTests = groupData.tests;
            const totalChildren = childTests.length;

            if (groupMatches) {
                groupData.element.style.display = "";
                groupData.container.style.display = "";
                groupData.btn.textContent = "▼";
                groupData.btn.title = "Collapse group";

                childTests.forEach((testElement) => {
                    testElement.style.display = "";
                    matchedCount++;
                });
            }

            // Fast native for-loop to check matching states
            for (let i = 0; i < totalChildren; i++) {
                if (childTests[i].style.display !== "none") {
                    hasVisibleTests = true;
                    break; // Found one matching child, safe to skip the rest!
                }
            }

            // Apply group toggle element updates efficiently
            groupData.element.style.display = hasVisibleTests ? "" : "none";

            // Performance Auto-Expand UI Engine
            if (!isQueryEmpty && hasVisibleTests) {
                groupData.container.style.display = "";
                groupData.btn.textContent = "▼";
                groupData.btn.title = "Collapse group";
            }
        });

        this.updateSearchCount(query, matchedCount);
    },

    initEventListeners() {
        elements.websiteDropdown.addEventListener("change", (event) => {
            selectedWebsiteFolder = event.target.value;
        });

        elements.searchInput.addEventListener("input", () => {
            this.filterTests(elements.searchInput.value);
        });

        elements.clearSearchButton.addEventListener("click", () => {
            this.handleSearchReset();
            elements.searchInput.focus();
        });

        elements.toggleAllBtn.addEventListener("click", () => {
            let allFullyChecked = true;
            let anyGroupFound = false;

            testGroupCache.forEach((groupData) => {
                const checkbox =
                    groupData.element.querySelector(".group-checkbox");
                if (checkbox) {
                    anyGroupFound = true;
                    if (!checkbox.checked || checkbox.indeterminate) {
                        allFullyChecked = false;
                    }
                }
            });

            const targetState = anyGroupFound ? !allFullyChecked : true;

            testGroupCache.forEach((groupData) => {
                const groupCheckbox =
                    groupData.element.querySelector(".group-checkbox");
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

            if (targetState) {
                elements.toggleAllBtn.setAttribute("data-tooltip", "Clear All");
            } else {
                elements.toggleAllBtn.setAttribute(
                    "data-tooltip",
                    "Select All",
                );
            }
        });

        elements.runBtn.addEventListener("click", async () => {
            const checked = Array.from(
                document.querySelectorAll(".test-checkbox:checked"),
            );

            if (checked.length === 0) {
                alert("Please select at least one test.");
                return;
            }

            const userInputUrl = document
                .getElementById("baseUrlInput")
                .value.trim();
            const usernameInput = document
                .getElementById("modalUser")
                .value.trim();
            const passwordInput = document
                .getElementById("modalPassword")
                .value.trim();

            if (!userInputUrl) {
                alert("Please enter a valid base URL.");
                return;
            }

            elements.runStatus.textContent = `Starting ${checked.length} tests...`;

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

                console.log("Selected test:", test);

                return `${test.file}:${test.line}:${test.column}`;
            });

            console.log("Tests being sent to Playwright:", selectedTests);

            this.setRunningState(true);

            try {
                const result = await electronBridge.runTests(
                    selectedTests,
                    userInputUrl,
                    { username: usernameInput, password: passwordInput },
                );

                console.log("Playwright result:", result);

                if (!result.success) {
                    elements.runStatus.textContent =
                        result.message || "Failed to start tests";

                    // runBtn.disabled = false;
                    this.setRunningState(false);
                }
            } catch (error) {
                console.error(error);
                elements.runStatus.textContent = error.message;
                // runBtn.disabled = false;
                this.setRunningState(false);
            }
        });

        elements.stopBtn.addEventListener("click", async () => {
            await electronBridge.stopTests();
        });

        elements.reportBtn.addEventListener("click", async () => {
            await electronBridge.showPlaywrightReport();
        });
    },

    bridgeListeners() {
        electronBridge.onPlaywrightEvent((event) => {
            console.log("Playwright event:", event);

            switch (event.type) {
                case "run-started":
                    elements.runStatus.textContent = `Running ${event.total} tests...`;
                    break;

                case "test-started":
                    this.updateTestStatus(event.test, "running");
                    break;

                case "test-finished":
                    this.updateTestStatus(event.test, event.result.status);
                    console.log(
                        "Test finished:",
                        event.test.title,
                        event.result.status,
                    );
                    break;

                case "run-finished":
                    // elements.runStatus.textContent = `Run ${event.status}`;
                    // elements.runBtn.disabled = false;
                    // break;
                    if (event.status === "interrupted") {
                        elements.runStatus.textContent =
                            "Execution Stopped: Canceled by user.";

                        // 💡 2. Instantly clean up any UI rows stuck showing a "running" status
                        const testElements =
                            elements.testsContainer.querySelectorAll(".test");
                        testElements.forEach((el) => {
                            const statusTextEl =
                                el.querySelector(".status-text");
                            const currentText = statusTextEl
                                ? statusTextEl.textContent.trim().toLowerCase()
                                : "";

                            if (currentText === "running") {
                                const mockTestObj = { id: el.dataset.testId };
                                this.updateTestStatus(mockTestObj, "stopped");
                            }
                        });
                    } else if (event.status === "passed") {
                        elements.runStatus.textContent =
                            "All selected tests passed.";
                    } else {
                        elements.runStatus.textContent = "Some tests failed.";
                    }

                    // 💡 3. Unlock your application's state and enable the report button
                    this.setRunningState(false);
                    if (elements.reportBtn) {
                        elements.reportBtn.disabled = false;
                    }
                    break;
            }
        });

        electronBridge.onOutput((data) => {
            console.log("[Playwright]", data);
        });

        electronBridge.onFinished((resultPayload) => {
            const { code, interrupted } = resultPayload;

            if (interrupted) {
                elements.runStatus.textContent =
                    "Execution Stopped: Canceled by user.";

                const testElements =
                    elements.testsContainer.querySelectorAll(".test");
                testElements.forEach((el) => {
                    const statusTextEl = el.querySelector(".status-text");
                    const currentText = statusTextEl
                        ? statusTextEl.textContent.trim().toLowerCase()
                        : "";

                    if (currentText === "running") {
                        const mockTestObj = { id: el.dataset.testId };
                        this.updateTestStatus(mockTestObj, "stopped");
                    }
                });
                return;
            }

            if (code === 0) {
                elements.runStatus.textContent = "All selected tests passed.";
            } else {
                elements.runStatus.textContent = "Some tests failed.";
            }
        });
    },
};
