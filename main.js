if (require("electron-squirrel-startup")) return;

const {
    app,
    BrowserWindow,
    ipcMain,
    nativeTheme,
    dialog,
} = require("electron");
const path = require("node:path");
const xml2js = require("xml2js");
const { readExcel, writeToExcel } = require("./utils/excelReader");

app.commandLine.appendSwitch("disable-crash-reporter");

const { initAutoUpdater } = require("./services/updater");
const repoService = require("./services/repoService");
const testRunner = require("./services/testRunner");
const { group } = require("node:console");

// const API_BASE_URL = "http://192.168.1.99:8080/api"; // Replace with your server IP/port
// const LOGIN_CREDENTIALS = {
//     username: "admin",
//     password: "adm!n$25",
//     provider: "local",
// };

let apiConfig = {
    baseUrl: "",
    credentials: {
        username: "",
        password: "",
        provider: "local", // Always stays "local"
    },
};
let cachedAccessToken = null;
const templateCache = new Map();

const xmlParser = new xml2js.Parser({
    explicitArray: false,
    mergeAttrs: true,
    trim: true,
});

async function getAuthToken(forceRefresh = false) {
    if (!apiConfig.baseUrl || !apiConfig.credentials.username) {
        throw new Error("API URL and credentials must be configured first.");
    }

    if (cachedAccessToken && !forceRefresh) {
        return cachedAccessToken;
    }

    // Update "/auth/login" and body keys (username/email) to match your login API
    // const loginRes = await fetch(`${API_BASE_URL}/token/generate`, {
    const loginRes = await fetch(`${apiConfig.baseUrl}/token/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(apiConfig.credentials),
    });

    if (!loginRes.ok) {
        const errorText = await loginRes.text();
        console.error("Token generation failed:", loginRes.status, errorText);
        throw new Error(
            `Authentication failed (HTTP ${loginRes.status}): ${errorText}`,
        );
    }

    const data = await loginRes.json();
    cachedAccessToken = data.access_Token || data.token;

    if (!cachedAccessToken) {
        throw new Error(`Token missing in response: ${JSON.stringify(data)}`);
    }

    return cachedAccessToken;
}

function toArray(item) {
    if (!item) return [];
    return Array.isArray(item) ? item : [item];
}

function toCamelCase(str) {
    if (!str) return str;
    return str.charAt(0).toLowerCase() + str.slice(1);
}

function parseGroupNode(groupNode, useDefaultValues = false) {
    const section = {};

    for (const prop of toArray(groupNode.Property)) {
        if (useDefaultValues && prop.Value !== undefined) {
            if (prop.ValueType === "boolean") {
                section[prop.Name] =
                    String(prop.Value).toLowerCase() === "true";
            } else if (prop.ValueType === "number" && prop.Value !== "") {
                section[prop.Name] = Number(prop.Value);
            } else {
                section[prop.Name] = prop.Value;
            }
        } else {
            section[prop.Name] = "";
        }
    }

    for (const childGroup of toArray(groupNode.Group)) {
        const key = toCamelCase(childGroup.Name);
        section[key] = {
            ...(section[key] || {}),
            ...parseGroupNode(childGroup, useDefaultValues),
        };
    }

    console.log("section", section);
    return section;
}

function buildTemplateFromXml(xmlJson, useDefaultValues = false) {
    const driverRaw = String(xmlJson.DriverSection.Driver || "");
    const groups = toArray(xmlJson.DriverSection.Group);
    const isVariableXml = Boolean(xmlJson.DriverSection.ImportConfig);

    console.log("groups", groups);
    // Build all sections dynamically from whatever <Group> elements exist in XML
    const dynamicSections = {};
    for (const group of groups) {
        const key = toCamelCase(group.Name);
        console.log("key", key);
        dynamicSections[key] = {
            ...(dynamicSections[key] || {}),
            ...parseGroupNode(group, useDefaultValues),
        };
        console.log("dynamic", dynamicSections);
    }

    // Variable XML includes ImportConfig -> attach driverName inside configuration
    if (isVariableXml) {
        return {
            driverName: driverRaw.toLowerCase(),
            ...dynamicSections,
        };
    }

    console.log("dynamicSections", dynamicSections);

    // Connection XML -> attach driverType at the root
    return {
        driverType: driverRaw.toUpperCase(),
        ...dynamicSections,
    };
}

let mainWindow;

/**
 * Creates the primary application BrowserWindow.
 */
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

    mainWindow.webContents.on("did-finish-load", () => {
        console.log("Electron UI loaded successfully");
    });

    mainWindow.webContents.on("render-process-gone", (_event, details) => {
        console.error("Renderer process terminated:", details);
    });
}

/**
 * Creates the modal configuration input dialog.
 */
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

// ==========================================
// IPC HANDLERS
// ==========================================

// Dialog controls
ipcMain.on("open-input-dialog", () => {
    createInputDialog();
});

ipcMain.on("submit-input-data", (_event, data) => {
    console.log("Received data from custom dialog:", data);
});

// Theme management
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

// Repository file listing
ipcMain.handle("test-repository:get-files", async () => {
    try {
        const files = await repoService.getTestFiles();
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

// Test discovery & synchronization
ipcMain.handle("tests:list", async (_event, websiteFolder) => {
    try {
        console.log("Syncing tests to runtime workspace...");
        repoService.syncDirectory(
            repoService.testProjectPath,
            testRunner.runtimeWorkspacePath,
        );
    } catch (syncError) {
        console.error("Sync failed:", syncError);
        return {
            success: false,
            message: `Sync error: ${syncError.message}`,
        };
    }

    return testRunner.listTests(websiteFolder);
});

const EXCEL_FILE_PATH =
    // "../workspace/tests/metrix-hub/assets/write_metrixhub_test_suite.xlsx";
    testRunner.excelFilePath;
// Read Excel File
ipcMain.handle("excel:read-sheet", async (event, sheetName) => {
    try {
        // const result = await dialog.showOpenDialog({
        //     title: "Select Excel File",
        //     properties: ["openFile"],
        //     filters: [
        //         {
        //             name: "Excel Files",
        //             extensions: ["xlsx", "xls"],
        //         },
        //     ],
        // });

        // if (result.canceled || !result.filePaths.length) {
        //     return {
        //         success: false,
        //         canceled: true,
        //     };
        // }

        // const filePath = result.filePaths[0];
        // const filePath =
        //     "C:/Users/Admin/Downloads/metrixhub-test-runner/test-data/metrixhub_test_suite.xlsx";
        // const filePath =
        //     "C:/Users/Admin/Downloads/write_metrixhub_test_suite.xlsx";
        const excelData = readExcel(EXCEL_FILE_PATH, sheetName);

        return {
            success: true,
            data: excelData,
        };
    } catch (error) {
        console.error("Excel reading failed:", error);

        return {
            success: false,
            error: error.message,
        };
    }
});

ipcMain.handle("excel:write-sheet", async (event, { sheetName, rows }) => {
    try {
        writeToExcel(EXCEL_FILE_PATH, sheetName, rows);

        return { success: true };
    } catch (error) {
        console.error("Failed to write Excel sheet:", error);
        return { success: false, error: error.message };
    }
});

// Handler to receive values from the renderer form
ipcMain.handle("set-api-config", (_event, { apiUrl, username, password }) => {
    // Clean trailing slashes and ensure "/api" is appended if your backend expects it
    let cleanUrl = String(apiUrl || "")
        .trim()
        .replace(/\/+$/, "");
    if (cleanUrl && !cleanUrl.endsWith("/api")) {
        cleanUrl = `${cleanUrl}/api`;
    }

    apiConfig = {
        baseUrl: cleanUrl,
        credentials: {
            username: String(username || "").trim(),
            password: String(password || ""),
            provider: "local",
        },
    };

    // Clear cached token and templates so new credentials take effect immediately
    cachedAccessToken = null;
    templateCache.clear();

    return { success: true };
});

ipcMain.handle(
    "get-driver-template",
    async (_event, driverName, templateType = "variable") => {
        if (!apiConfig.baseUrl) {
            throw new Error(
                "API URL is not configured. Please submit the form first.",
            );
        }

        const normalized = String(driverName).trim().toLowerCase();
        const cacheKey = `${templateType}:${normalized}`;

        if (templateCache.has(cacheKey)) {
            return templateCache.get(cacheKey);
        }

        const endpoint =
            templateType === "connection"
                ? `connections/driver-template/${encodeURIComponent(normalized)}`
                : `variable-xml/drivers/${encodeURIComponent(normalized)}`;

        let token = await getAuthToken();
        // let response = await fetch(`${API_BASE_URL}/${endpoint}`, {
        let response = await fetch(`${apiConfig.baseUrl}/${endpoint}`, {
            headers: {
                Authorization: `Bearer ${token}`,
            },
        });

        if (!response.ok) {
            const errorBody = await response.text();
            throw new Error(
                `Failed to load ${templateType} template for ${driverName} (HTTP ${response.status}): ${errorBody}`,
            );
        }

        const xmlText = await response.text();
        const parsedXml = await xmlParser.parseStringPromise(xmlText);
        const jsonTemplate = buildTemplateFromXml(parsedXml, false);

        templateCache.set(cacheKey, jsonTemplate);
        console.log("Template", jsonTemplate);
        return jsonTemplate;
    },
);

// Test execution & control
ipcMain.handle(
    "playwright:run",
    async (
        _event,
        selectedTests,
        userInputUrl,
        userApiInputUrl,
        credentials,
    ) => {
        return testRunner.runTests(
            selectedTests,
            userInputUrl,
            userApiInputUrl,
            credentials,
            () => mainWindow,
        );
    },
);

ipcMain.handle("playwright:stop", async () => {
    return testRunner.stopTests();
});

ipcMain.handle("open-playwright-report", async () => {
    return testRunner.openReport();
});

// ==========================================
// APP LIFECYCLE
// ==========================================

app.whenReady().then(async () => {
    createWindow();
    initAutoUpdater(app.isPackaged);

    try {
        await repoService.initializeTestRepository();
        console.error("Failed to initialize test repository:");
    } catch (error) {
        console.error("Failed to initialize test repository:", error);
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

app.on("window-all-closed", () => {
    testRunner.terminateRunningProcess();

    if (process.platform !== "darwin") {
        app.quit();
    }
});
