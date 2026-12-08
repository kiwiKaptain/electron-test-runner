const { autoUpdater, dialog } = require("electron");
const { updateElectronApp } = require("update-electron-app");

/**
 * Initializes auto-updates for packaged production builds and configures event listeners.
 * @param {boolean} isPackaged
 */
function initAutoUpdater(isPackaged) {
    if (isPackaged) {
        updateElectronApp({
            repo: "kiwiKaptain/electron-test-runner",
            updateInterval: "30 minutes",
        });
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

    autoUpdater.on("update-downloaded", () => {
        console.log(
            "[Updater] Download finalized. Preparing deployment verification prompt.",
        );

        dialog
            .showMessageBox({
                type: "info",
                buttons: ["Restart Now", "Later"],
                title: "Application Update Available",
                message: "A new version has been successfully downloaded!",
                detail: "Click Restart to close the workspace and apply the new version immediately.",
            })
            .then((result) => {
                if (result.response === 0) {
                    autoUpdater.quitAndInstall();
                }
            });
    });

    autoUpdater.on("error", (err) => {
        console.error("[Updater] Execution anomaly identified:", err.message);
    });
}

module.exports = {
    initAutoUpdater,
};
