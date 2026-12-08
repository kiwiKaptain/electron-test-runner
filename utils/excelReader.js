// Import the library directly without destructuring { XLSX }
const XLSX = require("xlsx");

function readExcel(filePath, sheetName) {
    // Read the workbook using the now properly imported XLSX object
    const workbook = XLSX.readFile(filePath);
    const worksheet = workbook.Sheets[sheetName];

    if (!worksheet) {
        throw new Error(`Sheet ${sheetName} not found`);
    }

    // Read column names
    const sheetData = XLSX.utils.sheet_to_json(worksheet, {
        header: 1,
        defval: "",
    });

    const columns = (sheetData[0] || [])
        .map((column) => String(column).trim())
        .filter(Boolean);

    // Read row data
    const rows = XLSX.utils.sheet_to_json(worksheet, {
        defval: "",
    });

    return {
        columns,
        rows,
    };
}

function getTestRow(rows, testId) {
    const row = rows.find((r) => r.Test_ID === testId);
    if (!row) {
        throw new Error(`Test_ID "${testId}" not found in Excel sheet.`);
    }

    const cleanedJson = String(row.Parameters || "{}")
        .replace(/&apos;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/[\u201C\u201D]/g, '"');

    return {
        ...row,
        shouldExecute: String(row.Execute).toUpperCase() === "TRUE",
        params: JSON.parse(cleanedJson),
    };
}

function writeToExcel(filePath, sheetName, rows) {
    const workbook = XLSX.readFile(filePath);

    // Convert your updated JSON rows array back into a worksheet
    const updatedWorksheet = XLSX.utils.json_to_sheet(rows);
    workbook.Sheets[sheetName] = updatedWorksheet;

    // Save the workbook back to disk
    XLSX.writeFile(workbook, filePath);

    return { success: true };
}

module.exports = {
    readExcel,
    getTestRow,
    writeToExcel,
};
