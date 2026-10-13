import { ui } from "./modules/testManager.js";

// Settings Modal Overlay & Form Shell
const modal = document.getElementById("inputModal");
const showBtn = document.getElementById("showModalBtn");
const closeBtn = document.getElementById("closeModalBtn");
const form = document.getElementById("modalForm");

// Credentials & Form Input Controls
const passwordInput = document.getElementById("modalPassword");
const togglePasswordBtn = document.getElementById("togglePassword");

ui.initEventListeners();
window.discoveredTests = [];

showBtn.addEventListener("click", () => {
    modal.showModal();
});

closeBtn.addEventListener("click", () => {
    modal.close();
});

form.addEventListener("submit", async (e) => {
    const data = {
        username: document.getElementById("modalUser").value,
        password: document.getElementById("modalPassword").value,
    };
    console.log("Captured Data directly in frontend:", data);
    await ui.loadTests(ui.getSelectedFolder());
    ui.handleSearchReset();
});

if (togglePasswordBtn && passwordInput) {
    togglePasswordBtn.addEventListener("click", () => {
        const isShowing = passwordInput.type === "text";

        passwordInput.type = isShowing ? "password" : "text";
        togglePasswordBtn.setAttribute("data-visible", (!isShowing).toString());
        // togglePasswordBtn.setAttribute(
        //     "data-tooltip",
        //     isShowing ? "Hide password" : "Show password",
        // );
    });
}

ui.setRunningState(false);
ui.initializeDefaultCredentials();
ui.bridgeListeners();
ui.loadTests();
