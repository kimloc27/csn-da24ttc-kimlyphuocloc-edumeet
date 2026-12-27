"use strict";

// Kiểm thử tự động toàn bộ chức năng trên CSDL thật.
// Cách dùng: mở máy chủ bằng "npm start", mở thêm một cửa sổ dòng lệnh rồi gõ "npm test".
// Chương trình tự tạo tài khoản thử và tự xóa sau khi chạy xong.

const path = require("path");
try {
    process.loadEnvFile(path.join(__dirname, "..", ".env"));
} catch {
    // Không có .env thì dùng cổng mặc định.
}

const base = `http://localhost:${process.env.PORT || 3000}/api/`;
const stamp = Date.now().toString(36);
const mail = name => `thu-${name}-${stamp}@test.local`;
let passed = 0, failed = 0;

// Mỗi "client" là một người dùng có phiên đăng nhập riêng.
function client() {
    let cookie = "";
    return async (method, url, body) => {
        const response = await fetch(base + url, {
            method,
            headers: { "Content-Type": "application/json", cookie },
            body: method === "GET" ? undefined : JSON.stringify(body || {})
        });
        const setCookie = response.headers.get("set-cookie");
        if (setCookie) cookie = setCookie.split(";")[0];
        return { status: response.status, data: await response.json() };
    };
}

function check(name, ok) {
    ok ? passed++ : failed++;
    console.log(`${ok ? "ĐẠT      " : "KHÔNG ĐẠT"} | ${name}`);
}

function dateAfter(days) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"),
        String(d.getDate()).padStart(2, "0")].join("-");
}

async function main() {
    const guest = client(), sv1 = client(), sv2 = client(), gv = client(), admin = client();
    const pass = "matkhau1";
    const profile = {
        studentCode: "T1" + stamp, studentName: "Sinh viên Thử", studentClass: "DA24TTC",
        studentMajor: "Công nghệ thông tin", studentPhone: "0900000000"
    };
    const slot = {
        department: "Khoa Công nghệ thông tin", subject: "Cơ sở dữ liệu", date: dateAfter(5),
        start: "08:00", end: "09:00", place: "Phòng thử", mode: "Trực tiếp"
    };
    let r;

    r = await admin("POST", "login", { email: "admin@gmail.com", password: "admin123" });
    if (r.status !== 200) {
        console.log("Không đăng nhập được admin@gmail.com / admin123: " + r.data.message);
        process.exitCode = 1;
        return;
    }

    try {
        for (const [who, role] of [["sv1", "student"], ["sv2", "student"], ["gv", "lecturer"]]) {
            r = await guest("POST", "register",
                { name: "Tài khoản thử " + who, email: mail(who), password: pass, role });
            check(`Đăng ký tài khoản ${who}`, r.status === 201);
        }
        r = await guest("POST", "register",
            { name: "Trùng", email: mail("sv1"), password: pass, role: "student" });
        check("Từ chối email đã tồn tại", r.status === 409);
        r = await guest("POST", "register",
            { name: "Giả", email: mail("gia"), password: pass, role: "admin" });
        check("Không cho tự đăng ký quyền quản trị", r.status === 400);

        r = await sv1("POST", "login", { email: mail("sv1"), password: "sai-mat-khau" });
        check("Từ chối mật khẩu sai", r.status === 401);
        for (const [call, who] of [[sv1, "sv1"], [sv2, "sv2"], [gv, "gv"]]) {
            r = await call("POST", "login", { email: mail(who), password: pass });
            check(`Đăng nhập ${who}`, r.status === 200);
        }

        r = await gv("POST", "slots", slot);
        check("Giảng viên tạo khung giờ", r.status === 201);
        r = await gv("POST", "slots", { ...slot, start: "08:30", end: "09:30" });
        check("Từ chối khung giờ bị trùng", r.status === 409);
        r = await gv("POST", "slots", { ...slot, date: dateAfter(-1) });
        check("Từ chối ngày trong quá khứ", r.status === 400);
        r = await sv1("POST", "slots", slot);
        check("Sinh viên không tạo được khung giờ", r.status === 403);

        r = await gv("GET", "state");
        const slotId = r.data.slots[0].id;
        check("Đọc lại đúng ngày giờ và tiếng Việt", r.data.slots.length === 1 &&
            r.data.slots[0].date === slot.date && r.data.slots[0].start === "08:00" &&
            r.data.slots[0].place === "Phòng thử");

        r = await sv1("POST", "bookings", { slotId, content: "Hỏi bài" });
        check("Chưa có hồ sơ thì chưa được đăng ký lịch", r.status === 400);
        r = await sv1("PUT", "profile", profile);
        check("Lưu hồ sơ sinh viên", r.status === 200);
        r = await sv2("PUT", "profile", profile);
        check("Từ chối trùng mã sinh viên", r.status === 409);
        await sv2("PUT", "profile", { ...profile, studentCode: "T2" + stamp });

        const both = await Promise.all([
            sv1("POST", "bookings", { slotId, content: "Ôn tập khóa ngoại" }),
            sv2("POST", "bookings", { slotId, content: "Ôn tập khóa ngoại" })
        ]);
        check("Hai sinh viên bấm cùng lúc: chỉ một người đăng ký được",
            both.map(x => x.status).sort().join() === "201,409");
        const [winner, loser] = both[0].status === 201 ? [sv1, sv2] : [sv2, sv1];

        r = await loser("GET", "state");
        check("Sinh viên khác không xem được thông tin người đã đặt",
            Object.keys(r.data.bookings.find(b => b.slotId === slotId)).join() === "slotId");
        r = await gv("GET", "state");
        check("Giảng viên xem được sinh viên và nội dung tư vấn",
            r.data.bookings[0]?.consultationContent === "Ôn tập khóa ngoại" &&
            r.data.bookings[0]?.studentClass === "DA24TTC");
        r = await gv("DELETE", "slots/" + slotId);
        check("Không xóa được lịch đã có người đăng ký", r.status === 409);
        r = await loser("DELETE", "bookings/" + slotId);
        check("Không hủy được lịch của người khác", r.status === 404);
        r = await winner("DELETE", "bookings/" + slotId);
        check("Sinh viên hủy lịch của mình", r.status === 200);
        r = await gv("DELETE", "slots/" + slotId);
        check("Giảng viên xóa lịch còn trống", r.status === 200);

        r = await sv1("PUT", "password", { current: pass, password: "matkhau2" });
        check("Đổi mật khẩu", r.status === 200);
        r = await sv1("POST", "login", { email: mail("sv1"), password: pass });
        check("Mật khẩu cũ không còn dùng được", r.status === 401);

        r = await sv1("GET", "state");
        check("Sinh viên không xem được danh sách tài khoản", r.data.users.length === 0);
        r = await admin("GET", "state");
        const locked = r.data.users.find(u => u.email === mail("sv2"));
        await admin("PATCH", "admin/users/" + locked.id, { locked: true });
        r = await sv2("POST", "login", { email: mail("sv2"), password: pass });
        check("Tài khoản bị khóa không đăng nhập được", r.status === 403);

        // Để lại lịch có người đăng ký, xem xóa tài khoản có dọn sạch không.
        await gv("POST", "slots", slot);
        r = await gv("GET", "state");
        await sv1("POST", "login", { email: mail("sv1"), password: "matkhau2" });
        r = await sv1("POST", "bookings", { slotId: r.data.slots[0].id, content: "Thử" });
        check("Khung giờ mới đăng ký lại được", r.status === 201);
    } finally {
        r = await admin("GET", "state");
        for (const user of r.data.users.filter(u => u.email.endsWith(`-${stamp}@test.local`))) {
            await admin("DELETE", "admin/users/" + user.id);
        }
        r = await admin("GET", "state");
        check("Quản trị viên xóa tài khoản cùng dữ liệu liên quan",
            !r.data.users.some(u => u.email.includes(stamp)) &&
            !r.data.slots.some(s => s.lecturerEmail.includes(stamp)));
    }

    console.log(`\nKết quả: ${passed} đạt, ${failed} không đạt.`);
    if (failed) process.exitCode = 1;
}

main().catch(error => {
    console.error("Không chạy được kiểm thử. Đã mở máy chủ (npm start) chưa?", error.message);
    process.exitCode = 1;
});
