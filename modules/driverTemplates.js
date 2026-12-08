export const VARIABLE_DRIVER_TEMPLATES = {
    modbus: {
        nodeName: "",
        basicInfo: {
            variableName: "",
            groupName: "",
        },
        config: {
            driverName: "modbus",
            instanceName: "",
            connectionName: "",
            objectType: "",
            address: "",
            priority: "",
            writable: false,
            dataType: "",
        },
        scaling: {
            inputMin: 0,
            inputMax: 100,
            outputMin: 0,
            outputMax: 100,
            decimalPoints: 2,
        },
        historian: {
            type: "",
            time: 0,
        },
        description: "",
    },
    iec61850: {
        nodeName: "",
        basicInfo: {
            variableName: "",
            groupName: "",
        },
        config: {
            driverName: "IEC61850",
            instanceName: "",
            connectionName: "",
            objectType: "",
            address: "",
            priority: "",
            writable: false,
            dataType: "",
        },
        scaling: {
            inputMin: 0,
            inputMax: 100,
            outputMin: 0,
            outputMax: 100,
            decimalPoints: 2,
        },
        historian: {
            type: "",
            time: 0,
        },
        description: "",
    },
    opc_ua: {
        nodeName: "",
        basicInfo: {
            variableName: "",
            groupName: "",
        },
        config: {
            driverName: "opc_ua",
            instanceName: "",
            connectionName: "",
            objectType: "",
            address: "",
            priority: "",
            writable: false,
            dataType: "",
        },
        scaling: {
            inputMin: 0,
            inputMax: 100,
            outputMin: 0,
            outputMax: 100,
            decimalPoints: 2,
        },
        historian: {
            type: "",
            time: 1000,
        },
        description: "",
    },
    mysql: {
        nodeName: "",
        basicInfo: {
            variableName: "",
            groupName: "",
        },
        config: {
            driverName: "mysql",
            instanceName: "",
            connectionName: "",
            sourceType: "",
            tableName: "",
            procedure: "",
            customQuery: "",
            queryType: "",
            tagNameColumn: "",
            tagKey: "",
            tagValueColumn: "",
            timestampColumn: "",
            timestampFormat: "",
            customTimestampFormat: "",
            timestampTimeZone: "",
            dataType: "Float",
        },
        scaling: {
            inputMin: 0,
            inputMax: 100,
            outputMin: 0,
            outputMax: 100,
            decimalPoints: 2,
        },
    },
    mssql: {
        nodeName: "",
        basicInfo: {
            variableName: "",
            groupName: "",
        },
        config: {
            driverName: "mssql",
            instanceName: "",
            connectionName: "",
            sourceType: "",
            schemaName: "",
            tableName: "",
            procedure: "",
            customQuery: "",
            queryType: "",
            tagNameColumn: "",
            tagKey: "",
            tagValueColumn: "",
            timestampColumn: "",
            timestampFormat: "",
            customTimestampFormat: "",
            timestampTimeZone: "",
            dataType: "Float",
        },
        scaling: {
            inputMin: 0,
            inputMax: 100,
            outputMin: 0,
            outputMax: 100,
            decimalPoints: 2,
        },
    },
    postgres: {
        nodeName: "",
        basicInfo: {
            variableName: "",
            groupName: "",
        },
        config: {
            driverName: "postgres",
            instanceName: "",
            connectionName: "",
            sourceType: "",
            schemaName: "",
            tableName: "",
            procedure: "",
            customQuery: "",
            queryType: "",
            tagNameColumn: "",
            tagKey: "",
            tagValueColumn: "",
            timestampColumn: "",
            timestampFormat: "",
            customTimestampFormat: "",
            timestampTimeZone: "",
            dataType: "Float",
        },
        scaling: {
            inputMin: 0,
            inputMax: 100,
            outputMin: 0,
            outputMax: 100,
            decimalPoints: 2,
        },
    },
};

export function getDriverTemplate(driverName) {
    const key = String(driverName || "")
        .trim()
        .toLowerCase();
    const template = VARIABLE_DRIVER_TEMPLATES[key];
    return template ? structuredClone(template) : null;
}

// Support both browser <script> tag and CommonJS require()
if (typeof module !== "undefined" && module.exports) {
    module.exports = { VARIABLE_DRIVER_TEMPLATES, getDriverTemplate };
}
