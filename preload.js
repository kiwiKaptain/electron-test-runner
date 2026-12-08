const { contextBridge, ipcRenderer } = require("electron");

const createIpcListener = (channel) => (callback) => {
    ipcRenderer.removeAllListeners(channel);
    ipcRenderer.on(channel, (_event, ...args) => callback(...args));
};

/** @type {electronAPI} */
const electronAPI = {
    // Environment defaults
    baseUrl: process.env.BASE_URL || "https://playwright.dev",
    apiUrl: process.env.API_URL || "https://playwright.dev",
    defaultUser: process.env.TEST_USERNAME || "",
    defaultPassword: process.env.TEST_PASSWORD || "",

    // Test execution & discovery
    listTests: (websiteFolder) =>
        ipcRenderer.invoke("tests:list", websiteFolder),

    runTests: (tests, userInputUrl, userApiInputUrl, credentials) =>
        ipcRenderer.invoke(
            "playwright:run",
            tests,
            userInputUrl,
            userApiInputUrl,
            credentials,
        ),

    stopTests: () => ipcRenderer.invoke("playwright:stop"),

    showPlaywrightReport: () => ipcRenderer.invoke("open-playwright-report"),

    // Dialog & custom input communication
    openInputDialog: () => ipcRenderer.send("open-input-dialog"),

    sendData: (data) => ipcRenderer.send("submit-input-data", data),

    // Repository & files
    getTestFiles: () => ipcRenderer.invoke("test-repository:get-files"),

    // Theme toggles
    toggleDarkMode: () => ipcRenderer.invoke("dark-mode:toggle"),
    setSystemTheme: () => ipcRenderer.invoke("dark-mode:system"),

    // Read excel file
    readExcelSheet: (sheetName) =>
        ipcRenderer.invoke("excel:read-sheet", sheetName),
    writeExcelSheet: (sheetName, rows) =>
        ipcRenderer.invoke("excel:write-sheet", { sheetName, rows }),

    // Website Config
    setApiConfig: (config) => ipcRenderer.invoke("set-api-config", config),
    getDriverTemplate: (driverName, templateType) =>
        ipcRenderer.invoke("get-driver-template", driverName, templateType),

    // Event streams
    onPlaywrightEvent: createIpcListener("playwright:event"),
    onOutput: createIpcListener("playwright:output"),
    onTestStatus: createIpcListener("playwright:test-status"),
    onFinished: createIpcListener("playwright:finished"),
    onRepositoryError: createIpcListener("test-repository:error"),
};

contextBridge.exposeInMainWorld("electronAPI", electronAPI);
