const VARIABLE_DRIVER_TEMPLATES = {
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
            objectType: " Register",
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
            type: "OnChange",
            time: 1000,
        },
        description: "",
    },
    opcua: {
        nodeName: "",
        basicInfo: {
            variableName: "",
            groupName: "",
        },
        config: {
            driverName: "opcua",
            instanceName: "OPCUA_Inst_01",
            connectionName: "Conn_OPCUA_01",
            nodeId: "ns=2;s=Channel1.Device1.Tag1",
            samplingInterval: 1000,
            writable: false,
            dataType: "Double",
        },
        scaling: {
            inputMin: 0,
            inputMax: 100,
            outputMin: 0,
            outputMax: 100,
            decimalPoints: 2,
        },
        historian: {
            type: "OnChange",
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
            instanceName: "MySQL_Inst_01",
            connectionName: "Conn_MySQL_01",
            tableName: "",
            columnName: "",
            pollingRate: 1000,
            dataType: "Float",
        },
        scaling: {
            inputMin: 0,
            inputMax: 100,
            outputMin: 0,
            outputMax: 100,
            decimalPoints: 2,
        },
        historian: {
            type: "Periodic",
            time: 5000,
        },
        description: "",
    },
    mssql: {
        nodeName: "",
        basicInfo: {
            variableName: "",
            groupName: "",
        },
        config: {
            driverName: "mssql",
            instanceName: "MSSQL_Inst_01",
            connectionName: "Conn_MSSQL_01",
            tableName: "",
            columnName: "",
            pollingRate: 1000,
            dataType: "Float",
        },
        scaling: {
            inputMin: 0,
            inputMax: 100,
            outputMin: 0,
            outputMax: 100,
            decimalPoints: 2,
        },
        historian: {
            type: "Periodic",
            time: 5000,
        },
        description: "",
    },
};

function getDriverTemplate(driverName) {
    const key = String(driverName || "")
        .trim()
        .toLowerCase();
    const template = DRIVER_TEMPLATES[key];
    return template ? structuredClone(template) : null;
}

// Support both browser <script> tag and CommonJS require()
if (typeof module !== "undefined" && module.exports) {
    module.exports = { DRIVER_TEMPLATES, getDriverTemplate };
}
