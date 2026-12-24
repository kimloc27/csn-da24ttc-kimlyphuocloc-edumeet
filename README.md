# EduMeet - Website đăng ký lịch tư vấn học tập

Đồ án cơ sở ngành: **Xây dựng website đăng ký lịch tư vấn học tập giữa sinh viên và giảng viên**.

- Sinh viên thực hiện: Kim Lý Phước Lộc, MSSV 110124110, lớp DA24TTC
- Giảng viên hướng dẫn: ThS. Dương Ngọc Vân Khanh
- Khoa Công nghệ Thông tin, Trường Kỹ thuật và Công nghệ, Trường Đại học Trà Vinh
- Bản demo: https://kimloc27.github.io/csn-da24ttc-kimlyphuocloc-edumeet/

## Chức năng

| Vai trò | Chức năng |
| --- | --- |
| Sinh viên | Xem, tìm kiếm, lọc lịch trống; đăng ký kèm nội dung cần tư vấn; hủy lịch; cập nhật hồ sơ |
| Giảng viên | Tạo khung giờ; xem sinh viên đã đăng ký; xóa lịch còn trống |
| Quản trị viên | Thêm, sửa tên, khóa, xóa tài khoản; đặt lại mật khẩu; quản lý toàn bộ lịch; sao lưu dữ liệu |

Mọi tài khoản đều đổi được mật khẩu; sinh viên và giảng viên đổi được ảnh đại diện.

## Hai chế độ chạy

| | Có cơ sở dữ liệu | Bản demo |
| --- | --- | --- |
| Cách mở | `npm start` rồi vào http://localhost:3000 | GitHub Pages hoặc mở thẳng `index.html` |
| Nơi lưu dữ liệu | SQL Server | LocalStorage của trình duyệt |
| Mật khẩu | Lưu mã băm (scrypt) | Lưu nguyên văn, chỉ để dùng thử |

Website tự nhận biết: có máy chủ thì dùng SQL Server, không có thì chạy bản demo. GitHub Pages chỉ chứa được website tĩnh nên không chạy được Node.js và SQL Server.

## Cài đặt với SQL Server (Windows)

Cần có sẵn: [Node.js](https://nodejs.org) phiên bản 22 trở lên, SQL Server và SQL Server Management Studio (SSMS).

1. Mở `database/edumeet.sql` bằng SSMS, nhấn **F5** để tạo cơ sở dữ liệu và dữ liệu mẫu.
2. Sao chép file `.env.example` thành `.env`. Sửa `DB_SERVER` cho giống ô **Server name** khi mở SSMS, ví dụ `localhost` hoặc `localhost\SQLEXPRESS`.
3. Mở cửa sổ dòng lệnh tại thư mục dự án và chạy:

   ```
   npm install
   npm start
   ```

4. Khi thấy dòng "Đã kết nối SQL Server", mở http://localhost:3000.

### Tài khoản mẫu

| Vai trò | Email | Mật khẩu |
| --- | --- | --- |
| Sinh viên | demo@gmail.com | 123456 |
| Giảng viên | giangvien@gmail.com | 123456 |
| Quản trị viên | admin@gmail.com | admin123 |

### Kiểm thử

Giữ máy chủ đang chạy, mở thêm một cửa sổ dòng lệnh rồi gõ `npm test`. Chương trình chạy 30 phép kiểm tra bằng tài khoản thử và tự xóa các tài khoản đó khi xong.

### Lỗi thường gặp

- **"CHƯA kết nối được CSDL"**: kiểm tra dịch vụ SQL Server đang chạy, đã chạy `edumeet.sql` và `DB_SERVER` đúng tên.
- **Không đăng nhập được bằng tài khoản Windows**: đổi `DB_AUTH=sql`, điền `DB_USER` và `DB_PASSWORD`. Cách này cần bật SQL Server Authentication và giao thức TCP/IP.
- **Cổng 3000 đang bận**: đổi `PORT` trong `.env`.

## Cơ sở dữ liệu

| Bảng | Nội dung |
| --- | --- |
| `Users` | Tài khoản, vai trò, mật khẩu đã băm |
| `StudentProfiles` | Hồ sơ sinh viên (1-1 với `Users`) |
| `Departments`, `Subjects` | Khoa và môn học |
| `Slots` | Khung giờ tư vấn của giảng viên |
| `Bookings` | Lượt đăng ký; `SlotId` là duy nhất nên mỗi khung giờ chỉ có một sinh viên |

## Cấu trúc thư mục

```
index.html            Trang đăng nhập, đăng ký
html/                 Trang sinh viên, giảng viên, quản trị viên
style.css             Giao diện dùng chung
script.js, admin.js   Xử lý trên giao diện
api.js                Gọi máy chủ, tự chuyển sang bản demo khi không có máy chủ
server/               Máy chủ Express, kết nối SQL Server, kiểm thử
database/             File tạo CSDL và các câu truy vấn mẫu
images/               Logo, ảnh nền
poster/               Poster giới thiệu đề tài
progress-report/      Đề cương, báo cáo tiến độ, quyển báo cáo
```

## Công nghệ

HTML, CSS, JavaScript, Node.js, Express, SQL Server (thư viện `mssql`), Git, GitHub Pages.
