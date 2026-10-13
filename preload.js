const { contextBridge, ipcRenderer } = require("electron");

const createIpcListener = (channel) => (callback) => {
    ipcRenderer.removeAllListeners(channel);
    ipcRenderer.on(channel, (event, ...args) => callback(...args));
};

contextBridge.exposeInMainWorld("electronAPI", {
    baseUrl: process.env.BASE_URL || "https://playwright.dev",
    defaultUser: process.env.TEST_USERNAME || "",
    defaultPassword: process.env.TEST_PASSWORD || "",

    ping: () => ipcRenderer.invoke("ping"),

    listTests: (websiteFolder) =>
        ipcRenderer.invoke("tests:list", websiteFolder),

    runTests: (tests, userInputUrl, credentials) =>
        ipcRenderer.invoke("playwright:run", tests, userInputUrl, credentials),

    stopTests: () => ipcRenderer.invoke("playwright:stop"),

    showPlaywrightReport: () => ipcRenderer.invoke("open-playwright-report"),

    openInputDialog: () => ipcRenderer.send("open-input-dialog"),

    sendData: (data) => ipcRenderer.send("submit-input-data", data),

    onPlaywrightEvent: createIpcListener("playwright:event"),

    onOutput: createIpcListener("playwright:output"),

    onTestStatus: createIpcListener("playwright:test-status"),

    onFinished: createIpcListener("playwright:finished"),
});
