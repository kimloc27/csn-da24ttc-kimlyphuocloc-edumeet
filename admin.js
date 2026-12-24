"use strict";

// Trang quản trị: chạy sau khi script.js đã tải xong dữ liệu
// (từ SQL Server hoặc từ LocalStorage ở bản demo).
appReady.then(function () {
    const admin = requireRole("admin");
    if (!admin) return;

    const ROLE_NAMES = { student: "Sinh viên", lecturer: "Giảng viên" };
    const byId = id => document.getElementById(id);

    // Popup dùng chung: thông báo, xác nhận (cancel) hoặc nhập liệu (input).
    // Trả về null/false nếu bấm Hủy, chuỗi đã nhập hoặc true nếu bấm Đồng ý.
    function popup({ icon = "✓", title, message, cancel = false, input = false }) {
        return new Promise(resolve => {
            const overlay = document.createElement("div");
            overlay.className = "modal-overlay";
            overlay.innerHTML = `
                <form class="password-modal" novalidate>
                    <div class="password-modal-icon"></div>
                    <h2></h2>
                    <p class="muted"></p>
                    <input type="text" style="width:100%;padding:12px;margin-bottom:14px">
                    <div class="profile-required-actions">
                        <button type="button" class="btn btn-outline">Hủy</button>
                        <button type="submit" class="btn btn-primary">Đồng ý</button>
                    </div>
                </form>`;

            const form = overlay.querySelector("form");
            const field = overlay.querySelector("input");
            const cancelButton = overlay.querySelector(".btn-outline");

            overlay.querySelector(".password-modal-icon").textContent = icon;
            overlay.querySelector("h2").textContent = title;
            overlay.querySelector("p").textContent = message;
            if (!input) field.remove();
            if (!cancel && !input) cancelButton.remove();

            const close = result => {
                overlay.remove();
                resolve(result);
            };

            cancelButton.addEventListener("click", () => close(input ? null : false));
            form.addEventListener("submit", event => {
                event.preventDefault();
                close(input ? field.value : true);
            });

            document.body.appendChild(overlay);
            (input ? field : overlay.querySelector(".btn-primary")).focus();
        });
    }

    function notify(message, success = false) {
        return popup({
            icon: success ? "✓" : "⚠️",
            title: success ? "Thành công" : "Thông báo",
            message
        });
    }

    function ask(message) {
        return popup({ icon: "⚠️", title: "Xác nhận", message, cancel: true });
    }

    // Gửi thao tác lên máy chủ; lỗi thì hiện thông báo và trả về false.
    async function send(method, path, body) {
        try {
            await API.send(method, path, body);
            return true;
        } catch (error) {
            notify(error.message);
            return false;
        }
    }

    function accounts() {
        return getUsers().filter(user => user.role !== "admin");
    }

    function addButton(cell, text, onClick) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "btn btn-outline";
        button.textContent = text;
        button.addEventListener("click", onClick);
        cell.appendChild(button);
    }

    function render() {
        const all = accounts();
        byId("student-total").textContent = all.filter(u => u.role === "student").length;
        byId("lecturer-total").textContent = all.filter(u => u.role === "lecturer").length;

        const keyword = byId("account-search").value.trim().toLowerCase();
        const role = byId("account-role").value;
        const list = byId("account-list");
        list.replaceChildren();

        all.filter(u => (!role || u.role === role) &&
                (u.name + " " + u.email).toLowerCase().includes(keyword))
            .forEach(user => {
                const row = list.insertRow();
                row.insertCell().textContent = user.name;
                row.insertCell().textContent = user.email;

                // Cột mật khẩu: mặc định che, bấm Xem để hiện
                const passwordCell = row.insertCell();
                const passwordText = document.createElement("span");
                passwordText.textContent = API.online ? "Đã băm, không xem được" : "•••••• ";
                passwordCell.appendChild(passwordText);

                // CSDL chỉ lưu mã băm nên không ai xem lại được mật khẩu gốc.
                if (!API.online) {
                    let visible = false;
                    addButton(passwordCell, "Xem", event => {
                        visible = !visible;
                        passwordText.textContent = visible ? user.password + " " : "•••••• ";
                        event.target.textContent = visible ? "Ẩn" : "Xem";
                    });
                }

                row.insertCell().textContent = ROLE_NAMES[user.role];

                const actions = row.insertCell();
                addButton(actions, "Sửa tên", () => renameAccount(user.email));
                addButton(actions, user.locked ? "Mở khóa" : "Khóa", () => toggleLock(user.email));
                addButton(actions, "Đặt lại mật khẩu", () => resetPassword(user.email));
                addButton(actions, "Xóa", () => removeAccount(user));
            });
    }

    // Cập nhật một tài khoản rồi vẽ lại bảng
    async function updateUser(email, change, message) {
        const users = getUsers();
        const user = users.find(u => u.email === email);
        if (!user) return;

        if (API.online) {
            if (!await send("PATCH", "admin/users/" + user.id, change)) return;
        } else {
            Object.assign(user, change);
            saveData(KEYS.users, users);
        }
        render();
        renderSlots();
        notify(message + " " + email, true);
    }

    async function renameAccount(email) {
        const name = ((await popup({ icon: "✏️", title: "Sửa tên",
            message: "Nhập họ và tên mới cho " + email, input: true })) || "").trim();
        if (name) updateUser(email, { name }, "Đã đổi tên cho");
    }

    function toggleLock(email) {
        const user = getUsers().find(u => u.email === email);
        const lock = !user.locked;
        updateUser(email, { locked: lock }, lock ? "Đã khóa" : "Đã mở khóa");
    }

    function renderSlots() {
        const list = byId("slot-list");
        const bookings = getBookings();
        list.replaceChildren();

        getSlots().forEach(slot => {
            const booking = bookings.find(b => b.slotId === slot.id);
            const row = list.insertRow();
            [slot.lecturerName, slot.subject,
             `${formatDate(slot.date)} ${slot.start} - ${slot.end}`,
             booking ? `${booking.studentName} (${booking.studentCode})` : "Còn trống"]
                .forEach(value => row.insertCell().textContent = value);

            const actions = row.insertCell();
            if (booking) {
                addButton(actions, "Hủy đăng ký", async () => {
                    if (!await ask("Hủy đăng ký của " + booking.studentName + "?")) return;
                    if (API.online) {
                        if (!await send("DELETE", "bookings/" + slot.id)) return;
                    } else {
                        saveData(KEYS.bookings, getBookings().filter(b => b.slotId !== slot.id));
                    }
                    renderSlots();
                    notify("Đã hủy đăng ký.", true);
                });
            }
            addButton(actions, "Xóa lịch", async () => {
                if (!await ask("Xóa lịch này?")) return;
                if (API.online) {
                    if (!await send("DELETE", "slots/" + slot.id)) return;
                } else {
                    saveData(KEYS.slots, getSlots().filter(s => s.id !== slot.id));
                    saveData(KEYS.bookings, getBookings().filter(b => b.slotId !== slot.id));
                }
                renderSlots();
                notify("Đã xóa lịch.", true);
            });
        });
    }

    // Tải dữ liệu về máy dưới dạng file JSON (không kèm mật khẩu)
    function exportData() {
        const data = {
            users: getUsers().map(({ password, ...user }) => user),
            slots: getSlots(),
            bookings: getBookings()
        };
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob(
            [JSON.stringify(data, null, 2)], { type: "application/json" }));
        link.download = "edumeet-sao-luu-" + todayString() + ".json";
        link.click();
        URL.revokeObjectURL(link.href);
    }

    async function resetPassword(email) {
        const password = await popup({ icon: "🔐", title: "Đặt lại mật khẩu",
            message: "Nhập mật khẩu mới (ít nhất 6 ký tự) cho " + email, input: true });
        if (password === null) return;

        if (password.length < 6) {
            notify("Mật khẩu phải có ít nhất 6 ký tự.");
            return;
        }

        updateUser(email, { password }, "Đã đặt lại mật khẩu cho");
    }

    async function removeAccount(user) {
        if (!await ask("Xóa tài khoản " + user.email + " và các lịch liên quan?")) return;

        if (API.online) {
            if (!await send("DELETE", "admin/users/" + user.id)) return;
        } else {
            const email = user.email.toLowerCase();
            const slots = getSlots();
            const removedSlotIds = slots
                .filter(s => (s.lecturerEmail || "").toLowerCase() === email)
                .map(s => s.id);

            saveData(KEYS.users, getUsers().filter(u => u.email.toLowerCase() !== email));
            saveData(KEYS.slots, slots.filter(s => !removedSlotIds.includes(s.id)));
            saveData(KEYS.bookings, getBookings().filter(b =>
                (b.studentEmail || "").toLowerCase() !== email &&
                !removedSlotIds.includes(b.slotId)));
            localStorage.removeItem(getStudentProfileKey(user.email));
            localStorage.removeItem("edumeet_avatar_" + email);
        }

        render();
        renderSlots();
        notify("Đã xóa tài khoản " + user.email, true);
    }

    byId("admin-add-form").addEventListener("submit", async event => {
        event.preventDefault();
        const form = event.target;

        const name = byId("new-name").value.trim();
        const email = byId("new-email").value.trim().toLowerCase();
        const password = byId("new-user-password").value;
        const role = byId("new-role").value;
        const users = getUsers();

        if (!name || !email || password.length < 6) {
            notify("Vui lòng nhập đủ thông tin, mật khẩu ít nhất 6 ký tự.");
            return;
        }

        if (users.some(u => u.email.toLowerCase() === email)) {
            notify("Email này đã được đăng ký.");
            return;
        }

        if (API.online) {
            if (!await send("POST", "admin/users", { name, email, password, role })) return;
        } else {
            users.push({ id: makeId(), name, email, password, role });
            saveData(KEYS.users, users);
        }
        form.reset();
        render();
        notify("Đã thêm tài khoản " + email, true);
    });

    byId("admin-name").textContent = admin.name;
    byId("admin-logout").addEventListener("click", logout);
    byId("account-search").addEventListener("input", render);
    byId("account-role").addEventListener("change", render);
    byId("export-data").addEventListener("click", exportData);
    render();
    renderSlots();
});
