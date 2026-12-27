"use strict";

const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { promisify } = require("util");

try {
    process.loadEnvFile(path.join(__dirname, "..", ".env"));
} catch {
    // Chưa có file .env thì dùng cấu hình mặc định.
}

const express = require("express");
const { query, isDuplicate, server, database } = require("./db");

const app = express();
const root = path.join(__dirname, "..");
const scrypt = promisify(crypto.scrypt);

app.disable("x-powered-by");
app.use(express.json({ limit: "4mb" }));

// ========================================
// 1. CÔNG CỤ DÙNG CHUNG
// ========================================

// Lỗi có thông báo để hiện cho người dùng.
class UserError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function text(value, maxLength, label) {
    const result = typeof value === "string" ? value.trim() : "";
    if (result.length > maxLength) {
        throw new UserError(400, `${label} dài quá ${maxLength} ký tự.`);
    }
    return result;
}

function checkPassword(value) {
    if (typeof value !== "string" || value.length < 6 || value.length > 100) {
        throw new UserError(400, "Mật khẩu phải có từ 6 đến 100 ký tự.");
    }
    return value;
}

function toId(value) {
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
        throw new UserError(400, "Mã không hợp lệ.");
    }
    return id;
}

// Băm mật khẩu: mỗi tài khoản có một chuỗi muối ngẫu nhiên riêng.
async function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString("hex");
    const hash = await scrypt(password, salt, 64);
    return salt + ":" + hash.toString("hex");
}

async function verifyPassword(password, saved) {
    const [salt, hash] = saved.split(":");
    const actual = await scrypt(String(password), salt, 64);
    return crypto.timingSafeEqual(actual, Buffer.from(hash, "hex"));
}

// ========================================
// 2. PHIÊN ĐĂNG NHẬP
// ========================================

const SESSION_HOURS = 8;
const sessions = new Map();     // mã phiên -> { userId, expires }

function readSessionId(req) {
    const match = /(?:^|;\s*)edumeet_sid=([a-f0-9]{64})/.exec(req.headers.cookie || "");
    return match ? match[1] : null;
}

function startSession(res, userId) {
    const now = Date.now();
    for (const [id, session] of sessions) {
        if (session.expires < now) sessions.delete(id);
    }

    const id = crypto.randomBytes(32).toString("hex");
    sessions.set(id, { userId: Number(userId), expires: now + SESSION_HOURS * 3600 * 1000 });
    res.cookie("edumeet_sid", id, {
        httpOnly: true, sameSite: "strict", maxAge: SESSION_HOURS * 3600 * 1000
    });
}

function endSessionsOf(userId, exceptId = null) {
    for (const [id, session] of sessions) {
        if (session.userId === Number(userId) && id !== exceptId) sessions.delete(id);
    }
}

async function currentUser(req) {
    const session = sessions.get(readSessionId(req));
    if (!session || session.expires < Date.now()) return null;

    const { rows } = await query(
        `SELECT UserId, FullName, Email, Role, Avatar
         FROM dbo.Users WHERE UserId = @id AND IsLocked = 0`,
        { id: session.userId }
    );
    return rows[0] || null;
}

// Chỉ cho đi tiếp khi đã đăng nhập và đúng vai trò.
function allow(...roles) {
    return async (req, res, next) => {
        const user = await currentUser(req);
        if (!user) throw new UserError(401, "Vui lòng đăng nhập lại.");
        if (roles.length && !roles.includes(user.Role)) {
            throw new UserError(403, "Bạn không có quyền thực hiện thao tác này.");
        }
        req.user = user;
        next();
    };
}

// ========================================
// 3. ĐỌC DỮ LIỆU CHO GIAO DIỆN
// ========================================

async function readSlots(user) {
    const { rows } = await query(
        `SELECT s.SlotId, u.Email, u.FullName, d.DepartmentName, m.SubjectName,
                CONVERT(CHAR(10), s.SlotDate, 23) AS SlotDate,
                CONVERT(CHAR(5), s.StartTime, 108) AS StartTime,
                CONVERT(CHAR(5), s.EndTime, 108) AS EndTime,
                s.Place, s.Mode
         FROM dbo.Slots s
         JOIN dbo.Users u ON u.UserId = s.LecturerId
         JOIN dbo.Subjects m ON m.SubjectId = s.SubjectId
         JOIN dbo.Departments d ON d.DepartmentId = m.DepartmentId
         WHERE @role <> 'lecturer' OR s.LecturerId = @id
         ORDER BY s.SlotDate, s.StartTime`,
        { role: user.Role, id: user.UserId }
    );

    return rows.map(row => ({
        id: String(row.SlotId),
        lecturerEmail: row.Email,
        lecturerName: row.FullName,
        department: row.DepartmentName,
        subject: row.SubjectName,
        date: row.SlotDate,
        start: row.StartTime,
        end: row.EndTime,
        place: row.Place,
        mode: row.Mode
    }));
}

async function readBookings(user) {
    const { rows } = await query(
        `SELECT b.BookingId, b.SlotId, b.StudentId, b.Content, u.Email,
                p.StudentName, p.StudentCode, p.ClassName, p.Major, p.Phone
         FROM dbo.Bookings b
         JOIN dbo.Slots s ON s.SlotId = b.SlotId
         JOIN dbo.Users u ON u.UserId = b.StudentId
         JOIN dbo.StudentProfiles p ON p.UserId = b.StudentId
         WHERE @role <> 'lecturer' OR s.LecturerId = @id`,
        { role: user.Role, id: user.UserId }
    );

    return rows.map(row => {
        // Sinh viên chỉ biết khung giờ đã có người đặt, không thấy thông tin người đó.
        if (user.Role === "student" && row.StudentId !== user.UserId) {
            return { slotId: String(row.SlotId) };
        }
        return {
            id: String(row.BookingId),
            slotId: String(row.SlotId),
            studentEmail: row.Email,
            studentName: row.StudentName,
            studentCode: row.StudentCode,
            studentClass: row.ClassName,
            studentMajor: row.Major,
            studentPhone: row.Phone,
            consultationContent: row.Content
        };
    });
}

async function readProfile(userId) {
    const { rows } = await query(
        `SELECT StudentCode, StudentName, CONVERT(CHAR(10), BirthDate, 23) AS BirthDate,
                Gender, ClassName, Major, Phone, Birthplace, Nationality, ContactEmail, Address
         FROM dbo.StudentProfiles WHERE UserId = @userId`,
        { userId }
    );
    const row = rows[0];
    return row ? {
        studentCode: row.StudentCode,
        studentName: row.StudentName,
        dob: row.BirthDate,
        gender: row.Gender,
        studentClass: row.ClassName,
        studentMajor: row.Major,
        studentPhone: row.Phone,
        birthplace: row.Birthplace,
        nationality: row.Nationality,
        email: row.ContactEmail,
        address: row.Address
    } : null;
}

async function readUsers() {
    const { rows } = await query(
        "SELECT UserId, FullName, Email, Role, IsLocked FROM dbo.Users ORDER BY UserId"
    );
    return rows.map(row => ({
        id: String(row.UserId),
        name: row.FullName,
        email: row.Email,
        role: row.Role,
        locked: Boolean(row.IsLocked)
    }));
}

async function readSubjects() {
    const { rows } = await query(
        `SELECT d.DepartmentName, m.SubjectName
         FROM dbo.Subjects m JOIN dbo.Departments d ON d.DepartmentId = m.DepartmentId
         ORDER BY d.DepartmentId, m.SubjectId`
    );
    const result = {};
    for (const row of rows) {
        (result[row.DepartmentName] ??= []).push(row.SubjectName);
    }
    return result;
}

app.get("/api/health", async (req, res) => {
    const { rows } = await query("SELECT COUNT(*) AS Total FROM dbo.Users");
    res.json({ database, users: rows[0].Total });
});

// Trả về đúng phần dữ liệu mà vai trò đang đăng nhập được phép xem.
app.get("/api/state", async (req, res) => {
    const user = await currentUser(req);
    if (!user) {
        await query("SELECT 1 AS Ok");      // báo lỗi ngay nếu chưa kết nối được CSDL
        return res.json({ me: null });
    }

    res.json({
        me: {
            id: String(user.UserId), name: user.FullName,
            email: user.Email, role: user.Role
        },
        avatar: user.Avatar,
        slots: await readSlots(user),
        bookings: await readBookings(user),
        profile: user.Role === "student" ? await readProfile(user.UserId) : null,
        subjects: user.Role === "lecturer" ? await readSubjects() : null,
        users: user.Role === "admin" ? await readUsers() : []
    });
});

// ========================================
// 4. TÀI KHOẢN
// ========================================

async function createUser(body) {
    const name = text(body.name, 100, "Họ tên");
    const email = text(body.email, 150, "Email").toLowerCase();
    const password = checkPassword(body.password);

    if (!name || !/^[^\s@]+@[^\s@]+$/.test(email)) {
        throw new UserError(400, "Vui lòng nhập đầy đủ họ tên và email hợp lệ.");
    }
    if (!["student", "lecturer"].includes(body.role)) {
        throw new UserError(400, "Vai trò không hợp lệ.");
    }

    try {
        await query(
            `INSERT INTO dbo.Users (FullName, Email, PasswordHash, Role)
             VALUES (@name, @email, @hash, @role)`,
            { name, email, hash: await hashPassword(password), role: body.role }
        );
    } catch (error) {
        if (isDuplicate(error)) throw new UserError(409, "Email này đã được đăng ký.");
        throw error;
    }
}

app.post("/api/register", async (req, res) => {
    await createUser(req.body || {});
    res.status(201).json({ ok: true });
});

app.post("/api/login", async (req, res) => {
    const body = req.body || {};
    const email = text(body.email, 150, "Email").toLowerCase();
    const { rows } = await query(
        "SELECT UserId, PasswordHash, IsLocked FROM dbo.Users WHERE Email = @email",
        { email }
    );
    const user = rows[0];

    if (!user || !await verifyPassword(body.password, user.PasswordHash)) {
        throw new UserError(401, "Email hoặc mật khẩu không chính xác.");
    }
    if (user.IsLocked) {
        throw new UserError(403, "Tài khoản đã bị khóa. Vui lòng liên hệ quản trị viên.");
    }

    startSession(res, user.UserId);
    res.json({ ok: true });
});

app.post("/api/logout", (req, res) => {
    sessions.delete(readSessionId(req));
    res.clearCookie("edumeet_sid");
    res.json({ ok: true });
});

app.put("/api/password", allow(), async (req, res) => {
    const { current, password } = req.body || {};
    const userId = req.user.UserId;
    const { rows } = await query(
        "SELECT PasswordHash FROM dbo.Users WHERE UserId = @userId", { userId });

    if (!await verifyPassword(current, rows[0].PasswordHash)) {
        throw new UserError(400, "Mật khẩu hiện tại không chính xác.");
    }

    await query("UPDATE dbo.Users SET PasswordHash = @hash WHERE UserId = @userId",
        { hash: await hashPassword(checkPassword(password)), userId });
    endSessionsOf(userId, readSessionId(req));
    res.json({ ok: true });
});

app.put("/api/avatar", allow(), async (req, res) => {
    const image = req.body?.image;
    if (typeof image !== "string" ||
        !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(image)) {
        throw new UserError(400, "Vui lòng chọn ảnh JPG, PNG hoặc WEBP.");
    }
    await query("UPDATE dbo.Users SET Avatar = @image WHERE UserId = @userId",
        { image, userId: req.user.UserId });
    res.json({ ok: true });
});

// ========================================
// 5. SINH VIÊN: HỒ SƠ, ĐĂNG KÝ, HỦY LỊCH
// ========================================

app.put("/api/profile", allow("student"), async (req, res) => {
    const body = req.body || {};
    const profile = {
        userId: req.user.UserId,
        code: text(body.studentCode, 20, "Mã sinh viên"),
        name: text(body.studentName, 100, "Họ tên"),
        birthDate: text(body.dob, 10, "Ngày sinh") || null,
        gender: text(body.gender, 10, "Giới tính"),
        className: text(body.studentClass, 30, "Lớp"),
        major: text(body.studentMajor, 100, "Ngành học"),
        phone: text(body.studentPhone, 10, "Số điện thoại"),
        birthplace: text(body.birthplace, 100, "Nơi sinh"),
        nationality: text(body.nationality, 50, "Quốc tịch"),
        contactEmail: text(body.email, 150, "Email"),
        address: text(body.address, 250, "Địa chỉ")
    };

    if (!profile.code || !profile.name || !profile.className || !profile.major) {
        throw new UserError(400, "Vui lòng nhập đầy đủ các thông tin bắt buộc.");
    }
    if (!/^[0-9]{10}$/.test(profile.phone)) {
        throw new UserError(400, "Số điện thoại gồm đúng 10 chữ số.");
    }
    if (profile.birthDate && !isRealDate(profile.birthDate)) {
        throw new UserError(400, "Ngày sinh không hợp lệ.");
    }

    try {
        const updated = await query(
            `UPDATE dbo.StudentProfiles
             SET StudentCode = @code, StudentName = @name, BirthDate = @birthDate,
                 Gender = @gender, ClassName = @className, Major = @major, Phone = @phone,
                 Birthplace = @birthplace, Nationality = @nationality,
                 ContactEmail = @contactEmail, Address = @address
             WHERE UserId = @userId`, profile);

        if (updated.count === 0) {
            await query(
                `INSERT INTO dbo.StudentProfiles
                    (UserId, StudentCode, StudentName, BirthDate, Gender, ClassName, Major,
                     Phone, Birthplace, Nationality, ContactEmail, Address)
                 VALUES (@userId, @code, @name, @birthDate, @gender, @className, @major,
                     @phone, @birthplace, @nationality, @contactEmail, @address)`, profile);
        }
    } catch (error) {
        if (isDuplicate(error)) {
            throw new UserError(409, "Mã sinh viên này đã được tài khoản khác sử dụng.");
        }
        throw error;
    }
    res.json({ ok: true });
});

function isRealDate(value) {
    const date = new Date(value + "T00:00:00Z");
    return /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

async function findSlot(slotId) {
    const { rows } = await query(
        `SELECT LecturerId, CONVERT(CHAR(10), SlotDate, 23) AS SlotDate,
                CONVERT(CHAR(5), StartTime, 108) AS StartTime
         FROM dbo.Slots WHERE SlotId = @slotId`, { slotId });
    if (!rows[0]) throw new UserError(404, "Không tìm thấy lịch. Hãy tải lại trang.");
    return rows[0];
}

function isFuture(date, time) {
    return new Date(`${date}T${time}:00`).getTime() > Date.now();
}

app.post("/api/bookings", allow("student"), async (req, res) => {
    const slotId = toId(req.body?.slotId);
    const content = text(req.body?.content, 1000, "Nội dung tư vấn");
    const studentId = req.user.UserId;

    if (!content) throw new UserError(400, "Vui lòng nhập nội dung cần tư vấn.");
    if (!await readProfile(studentId)) {
        throw new UserError(400, "Bạn cần hoàn thành hồ sơ sinh viên trước khi đăng ký.");
    }

    const slot = await findSlot(slotId);
    if (!isFuture(slot.SlotDate, slot.StartTime)) {
        throw new UserError(400, "Lịch đã bắt đầu hoặc đã qua giờ.");
    }

    // Hai sinh viên bấm cùng lúc: ràng buộc UNIQUE (SlotId) chỉ cho một người thành công.
    try {
        await query(
            `INSERT INTO dbo.Bookings (SlotId, StudentId, Content)
             VALUES (@slotId, @studentId, @content)`,
            { slotId, studentId, content }
        );
    } catch (error) {
        if (isDuplicate(error)) {
            throw new UserError(409, "Lịch này vừa được người khác đăng ký.");
        }
        throw error;
    }
    res.status(201).json({ ok: true });
});

// Sinh viên hủy lịch của mình; quản trị viên hủy được mọi lượt đăng ký.
app.delete("/api/bookings/:slotId", allow("student", "admin"), async (req, res) => {
    const slotId = toId(req.params.slotId);

    if (req.user.Role === "student") {
        const slot = await findSlot(slotId);
        if (!isFuture(slot.SlotDate, slot.StartTime)) {
            throw new UserError(400, "Không thể hủy lịch đã bắt đầu hoặc đã qua.");
        }
    }

    const { count } = await query(
        `DELETE FROM dbo.Bookings
         WHERE SlotId = @slotId AND (@role = 'admin' OR StudentId = @userId)`,
        { slotId, role: req.user.Role, userId: req.user.UserId }
    );
    if (count === 0) throw new UserError(404, "Không tìm thấy lượt đăng ký này.");
    res.json({ ok: true });
});

// ========================================
// 6. GIẢNG VIÊN: TẠO, XÓA KHUNG GIỜ
// ========================================

app.post("/api/slots", allow("lecturer"), async (req, res) => {
    const body = req.body || {};
    const slot = {
        lecturerId: req.user.UserId,
        department: text(body.department, 100, "Khoa"),
        subject: text(body.subject, 100, "Môn học"),
        date: text(body.date, 10, "Ngày"),
        start: text(body.start, 5, "Giờ bắt đầu"),
        end: text(body.end, 5, "Giờ kết thúc"),
        place: text(body.place, 300, "Địa điểm"),
        mode: text(body.mode, 20, "Hình thức")
    };
    const isTime = value => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

    if (!slot.place || !["Trực tiếp", "Trực tuyến"].includes(slot.mode)) {
        throw new UserError(400, "Vui lòng điền đầy đủ thông tin.");
    }
    if (!isRealDate(slot.date) || !isTime(slot.start) || !isTime(slot.end) ||
        slot.start >= slot.end) {
        throw new UserError(400, "Ngày không hợp lệ hoặc giờ kết thúc phải sau giờ bắt đầu.");
    }
    if (!isFuture(slot.date, slot.start)) {
        throw new UserError(400, "Giờ bắt đầu phải nằm trong tương lai.");
    }

    const { rows } = await query(
        `SELECT m.SubjectId FROM dbo.Subjects m
         JOIN dbo.Departments d ON d.DepartmentId = m.DepartmentId
         WHERE d.DepartmentName = @department AND m.SubjectName = @subject`,
        { department: slot.department, subject: slot.subject }
    );
    if (!rows[0]) throw new UserError(400, "Môn học không thuộc khoa đã chọn.");

    // Kiểm tra trùng giờ và thêm lịch trong cùng một câu lệnh.
    const { count } = await query(
        `INSERT INTO dbo.Slots (LecturerId, SubjectId, SlotDate, StartTime, EndTime, Place, Mode)
         SELECT @lecturerId, @subjectId, @date, @start, @end, @place, @mode
         WHERE NOT EXISTS (
             SELECT 1 FROM dbo.Slots WITH (UPDLOCK, HOLDLOCK)
             WHERE LecturerId = @lecturerId AND SlotDate = @date
               AND StartTime < @end AND EndTime > @start
         )`,
        {
            lecturerId: slot.lecturerId, subjectId: rows[0].SubjectId, date: slot.date,
            start: slot.start, end: slot.end, place: slot.place, mode: slot.mode
        }
    );
    if (count === 0) {
        throw new UserError(409, "Khung giờ này bị trùng với lịch bạn đã tạo.");
    }
    res.status(201).json({ ok: true });
});

app.delete("/api/slots/:id", allow("lecturer", "admin"), async (req, res) => {
    const slotId = toId(req.params.id);
    const slot = await findSlot(slotId);

    if (req.user.Role === "admin") {
        await query(
            `SET XACT_ABORT ON;
             BEGIN TRANSACTION;
             DELETE FROM dbo.Bookings WHERE SlotId = @slotId;
             DELETE FROM dbo.Slots WHERE SlotId = @slotId;
             COMMIT;`, { slotId });
        return res.json({ ok: true });
    }

    if (slot.LecturerId !== req.user.UserId) {
        throw new UserError(403, "Lịch này không phải của bạn.");
    }

    const { count } = await query(
        `DELETE FROM dbo.Slots
         WHERE SlotId = @slotId
           AND NOT EXISTS (SELECT 1 FROM dbo.Bookings WHERE SlotId = @slotId)`,
        { slotId }
    );
    if (count === 0) {
        throw new UserError(409, "Lịch này đã có sinh viên đăng ký nên không thể xóa.");
    }
    res.json({ ok: true });
});

// ========================================
// 7. QUẢN TRỊ VIÊN: TÀI KHOẢN
// ========================================

app.post("/api/admin/users", allow("admin"), async (req, res) => {
    await createUser(req.body || {});
    res.status(201).json({ ok: true });
});

app.patch("/api/admin/users/:id", allow("admin"), async (req, res) => {
    const userId = toId(req.params.id);
    const body = req.body || {};
    let result;

    if (body.name !== undefined) {
        const name = text(body.name, 100, "Họ tên");
        if (!name) throw new UserError(400, "Họ tên không được để trống.");
        result = await query(
            "UPDATE dbo.Users SET FullName = @name WHERE UserId = @userId AND Role <> 'admin'",
            { name, userId });
    } else if (body.password !== undefined) {
        result = await query(
            "UPDATE dbo.Users SET PasswordHash = @hash WHERE UserId = @userId AND Role <> 'admin'",
            { hash: await hashPassword(checkPassword(body.password)), userId });
    } else if (typeof body.locked === "boolean") {
        result = await query(
            "UPDATE dbo.Users SET IsLocked = @locked WHERE UserId = @userId AND Role <> 'admin'",
            { locked: body.locked, userId });
    } else {
        throw new UserError(400, "Không có thông tin cần cập nhật.");
    }

    if (result.count === 0) throw new UserError(404, "Không tìm thấy tài khoản.");
    if (body.password !== undefined || body.locked) endSessionsOf(userId);
    res.json({ ok: true });
});

// Xóa tài khoản cùng các lịch liên quan. Dùng giao dịch: lỗi giữa chừng thì hoàn tác hết.
app.delete("/api/admin/users/:id", allow("admin"), async (req, res) => {
    const userId = toId(req.params.id);
    const { rows } = await query(
        "SELECT Role FROM dbo.Users WHERE UserId = @userId", { userId });

    if (!rows[0]) throw new UserError(404, "Không tìm thấy tài khoản.");
    if (rows[0].Role === "admin") {
        throw new UserError(403, "Không thể xóa tài khoản quản trị viên.");
    }

    await query(
        `SET XACT_ABORT ON;
         BEGIN TRANSACTION;
         DELETE FROM dbo.Bookings
         WHERE StudentId = @userId
            OR SlotId IN (SELECT SlotId FROM dbo.Slots WHERE LecturerId = @userId);
         DELETE FROM dbo.Slots WHERE LecturerId = @userId;
         DELETE FROM dbo.Users WHERE UserId = @userId;
         COMMIT;`, { userId });
    endSessionsOf(userId);
    res.json({ ok: true });
});

// ========================================
// 8. TRANG WEB VÀ XỬ LÝ LỖI
// ========================================

app.use("/api", (req, res) => {
    res.status(404).json({ message: "Không có chức năng này." });
});

// Chỉ công khai đúng các file của giao diện (không lộ .env, mã nguồn máy chủ).
for (const file of ["index.html", "style.css", "script.js", "api.js", "admin.js"]) {
    app.get("/" + file, (req, res) => res.sendFile(path.join(root, file)));
}
app.get("/", (req, res) => res.sendFile(path.join(root, "index.html")));
app.use("/html", express.static(path.join(root, "html")));
app.use("/images", express.static(path.join(root, "images")));

app.use((error, req, res, next) => {
    if (error instanceof UserError) {
        return res.status(error.status).json({ message: error.message });
    }
    if (error.type === "entity.too.large") {
        return res.status(413).json({ message: "Dữ liệu gửi lên quá lớn." });
    }
    if (error.type === "entity.parse.failed") {
        return res.status(400).json({ message: "Dữ liệu gửi lên không hợp lệ." });
    }

    console.error("Lỗi:", error.message);
    res.status(503).json({
        message: "Không làm việc được với cơ sở dữ liệu. Hãy xem thông báo ở cửa sổ chạy máy chủ."
    });
});

const port = Number(process.env.PORT) || 3000;

// Mặc định chỉ máy này vào được. Đặt HOST=0.0.0.0 trong .env để mở cho máy cùng mạng Wi-Fi.
const host = process.env.HOST || "127.0.0.1";

app.listen(port, host, async error => {
    if (error) {
        console.error(`Không mở được cổng ${port}: ${error.message}`);
        process.exit(1);
    }
    console.log(`EduMeet đang chạy tại http://localhost:${port}`);

    if (host === "0.0.0.0") {
        for (const [name, addresses] of Object.entries(os.networkInterfaces())) {
            for (const item of addresses) {
                if (item.family === "IPv4" && !item.internal) {
                    console.log(`Máy khác cùng mạng (${name}): http://${item.address}:${port}`);
                }
            }
        }
    }

    try {
        const { rows } = await query("SELECT COUNT(*) AS Total FROM dbo.Users");
        console.log(`Đã kết nối SQL Server "${server}", CSDL ${database}: ${rows[0].Total} tài khoản.`);
    } catch (problem) {
        console.error(`CHƯA kết nối được CSDL "${database}" trên "${server}": ${problem.message}`);
        console.error("Kiểm tra: SQL Server đang chạy, đã chạy setup/database/edumeet.sql, DB_SERVER trong .env đúng.");
    }
});
