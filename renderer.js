import { ui } from "./modules/testManager.js";

const form = document.getElementById("modalForm");

// Tabs
const workspaceTabs = document.querySelectorAll(".workspace-tab");
const workspacePanels = document.querySelectorAll(".tab-panel");
// const loadParameters = document.getElementById("load-excel-btn");

// loadParameters.addEventListener("click", loadExcelParameters);

// expandAllBtn.addEventListener("click", function () {
//     const sections = document.querySelectorAll(".section-content");

//     const isExpanded = expandAllBtn.classList.contains("collapsed");

//     sections.forEach((section) => {
//         section.style.display = isExpanded ? "block" : "none";
//     });

//     expandAllBtn.classList.toggle("collapsed");

//     expandAllBtn.setAttribute(
//         "aria-label",
//         isExpanded ? "Collapse all" : "Expand all",
//     );

//     expandAllBtn.setAttribute(
//         "title",
//         isExpanded ? "Collapse all" : "Expand all",
//     );
// });

// async function loadExcelParameters() {
//     try {
//         const result = await window.electronAPI.readExcelSheet("DriverLogs");

//         if (result.canceled) return;

//         if (!result.success) {
//             throw new Error(result.error);
//         }

//         const { columns, rows } = result.data;

//         console.log("Excel Columns:", columns);
//         console.log("Excel Rows:", rows);

//         createParameterForm(columns);
//     } catch (error) {
//         console.error("Excel loading failed:", error);
//     }
// }

// function createParameterForm(columns) {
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
// }

// if (showBtn && modal) {
//     showBtn.addEventListener("click", () => {
//         modal.showModal();
//     });
// }

// if (closeBtn && modal) {
//     closeBtn.addEventListener("click", () => {
//         modal.close();
//     });
// }

if (form) {
    form.addEventListener("submit", async () => {
        const userEl = document.getElementById("modalUser");
        const passEl = document.getElementById("modalPassword");
        const data = {
            username: userEl ? userEl.value : "",
            password: passEl ? passEl.value : "",
        };

        console.log("Captured credentials in frontend:", data);
        await ui.loadTests(ui.getSelectedFolder());
        ui.handleSearchReset();
    });
}

// if (togglePasswordBtn && passwordInput) {
//     togglePasswordBtn.addEventListener("click", () => {
//         const isShowing = passwordInput.type === "text";
//         passwordInput.type = isShowing ? "password" : "text";
//         togglePasswordBtn.setAttribute("data-visible", (!isShowing).toString());
//         togglePasswordBtn.title = isShowing ? "Show password" : "Hide password";
//     });
// }

// workspaceTabs.forEach((tab) => {
//     tab.addEventListener("click", () => {
//         const selectedTab = tab.dataset.tab;

//         // Update active tab
//         workspaceTabs.forEach((item) => {
//             item.classList.toggle("active", item === tab);
//         });

//         // Update active panel
//         workspacePanels.forEach((panel) => {
//             panel.classList.toggle(
//                 "active",
//                 panel.id === `${selectedTab}-panel`,
//             );
//         });
//     });
// });

// Bootstrap application state & event listeners
ui.initSidebarResizer();
ui.initEventListeners();
ui.syncApiUrl();
ui.setRunningState(false);
ui.initializeDefaultCredentials();
ui.bridgeListeners();
ui.loadTests();
ui.loadExcelParameters();
