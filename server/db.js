"use strict";

// Kết nối SQL Server. Mọi câu lệnh đều truyền giá trị qua tham số (@ten)
// để tránh lỗi SQL Injection.

const useWindowsAuth = (process.env.DB_AUTH || "windows").toLowerCase() !== "sql";
const sql = useWindowsAuth ? require("mssql/msnodesqlv8") : require("mssql");

const server = process.env.DB_SERVER || "localhost";
const database = process.env.DB_NAME || "EduMeet";

// Máy nào cũng có ít nhất một trong các driver này; thử lần lượt từ mới đến cũ.
const ODBC_DRIVERS = [
    "ODBC Driver 18 for SQL Server",
    "ODBC Driver 17 for SQL Server",
    "ODBC Driver 13 for SQL Server",
    "SQL Server Native Client 11.0"
];

let connecting = null;

async function openPool() {
    if (!useWindowsAuth) {
        const [host, instanceName] = server.split("\\");
        return new sql.ConnectionPool({
            server: host,
            database,
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD,
            options: { instanceName, encrypt: true, trustServerCertificate: true }
        }).connect();
    }

    let lastError;
    for (const driver of ODBC_DRIVERS) {
        try {
            return await new sql.ConnectionPool({
                connectionString: `Driver={${driver}};Server=${server};Database=${database};` +
                    "Trusted_Connection=Yes;TrustServerCertificate=Yes;"
            }).connect();
        } catch (error) {
            // Máy không có driver này (mã IM002) thì thử driver kế tiếp.
            if (lastError === undefined || !/IM002|no default driver|Can't open lib/i.test(String(error.message))) {
                lastError = error;
            }
        }
    }
    throw lastError;
}

function connect() {
    if (!connecting) {
        connecting = openPool().catch(error => {
            connecting = null;      // lần sau sẽ thử kết nối lại
            throw error;
        });
    }
    return connecting;
}

function typeOf(value) {
    if (typeof value === "number") return sql.Int;
    if (typeof value === "boolean") return sql.Bit;
    return sql.NVarChar(sql.MAX);
}

// Chạy một câu lệnh, trả về { rows, count } (các dòng đọc được, số dòng bị thay đổi).
async function query(text, params = {}) {
    const pool = await connect();
    const request = pool.request();

    for (const [name, value] of Object.entries(params)) {
        request.input(name, typeOf(value), value ?? null);
    }

    const result = await request.query(text);
    return {
        rows: result.recordset || [],
        count: result.rowsAffected.reduce((sum, n) => sum + n, 0)
    };
}

// 2601 và 2627 là mã lỗi SQL Server báo trùng giá trị UNIQUE.
function isDuplicate(error) {
    return [2601, 2627].includes(error.number ?? error.code) ||
        /UNIQUE KEY|duplicate key/i.test(error.message);
}

module.exports = { query, isDuplicate, server, database };
