"use strict";

// Cầu nối giữa giao diện và cơ sở dữ liệu.
// - Mở qua máy chủ Node.js (npm start): dữ liệu nằm trong SQL Server.
// - Mở qua GitHub Pages hoặc mở thẳng file index.html: không có máy chủ,
//   website tự chạy bản demo với LocalStorage như trước.

const API = {
    online: false,
    state: { me: null },

    async connect() {
        if (location.protocol === "file:" || location.hostname.endsWith("github.io")) return;

        let response;
        try {
            response = await fetch("/api/state");
        } catch (error) {
            return;
        }

        // Máy chủ tĩnh (ví dụ Live Server) không có API, trả về trang HTML.
        if (!(response.headers.get("content-type") || "").includes("json")) return;

        this.online = true;
        const data = await response.json();
        if (response.ok) {
            this.state = data;
        } else {
            alert(data.message);
        }
    },

    // Tải lại dữ liệu mới nhất từ cơ sở dữ liệu.
    async load() {
        const response = await fetch("/api/state");
        const data = await response.json();
        if (!response.ok) throw new Error(data.message);
        this.state = data;
    },

    // Gửi một thao tác lên máy chủ. Lỗi thì ném ra Error kèm thông báo tiếng Việt.
    async send(method, path, body) {
        let response;
        try {
            response = await fetch("/api/" + path, {
                method,
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body || {})
            });
        } catch (error) {
            throw new Error("Không kết nối được máy chủ.");
        }

        const data = await response.json();
        if (!response.ok) throw new Error(data.message);
        await this.load();
    },

    // Trả dữ liệu theo đúng tên khóa mà script.js đang dùng.
    read(key) {
        const { me, users, slots, bookings, profile } = this.state;
        const byKey = {
            edumeet_current_user: me,
            edumeet_users: users,
            edumeet_slots: slots,
            edumeet_bookings: bookings
        };
        if (key in byKey) return byKey[key];
        if (me && key === "edumeet_student_profile_" + me.email.toLowerCase()) return profile;
        return null;
    }
};
