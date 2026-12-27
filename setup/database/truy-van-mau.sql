/* Các câu truy vấn để xem nhanh dữ liệu trong SSMS */
USE EduMeet;
GO

-- 1. Danh sách tài khoản (cột PasswordHash là mã băm, không phải mật khẩu)
SELECT UserId, FullName, Email, Role, IsLocked, PasswordHash
FROM dbo.Users;

-- 2. Các khung giờ còn trống
SELECT s.SlotId, u.FullName AS GiangVien, m.SubjectName AS MonHoc,
       s.SlotDate, s.StartTime, s.EndTime, s.Place, s.Mode
FROM dbo.Slots s
JOIN dbo.Users u ON u.UserId = s.LecturerId
JOIN dbo.Subjects m ON m.SubjectId = s.SubjectId
LEFT JOIN dbo.Bookings b ON b.SlotId = s.SlotId
WHERE b.BookingId IS NULL
ORDER BY s.SlotDate, s.StartTime;

-- 3. Sinh viên đã đăng ký lịch của từng giảng viên
SELECT u.FullName AS GiangVien, m.SubjectName AS MonHoc, s.SlotDate, s.StartTime,
       p.StudentCode AS MSSV, p.StudentName AS SinhVien, p.ClassName AS Lop, b.Content AS NoiDung
FROM dbo.Bookings b
JOIN dbo.Slots s ON s.SlotId = b.SlotId
JOIN dbo.Users u ON u.UserId = s.LecturerId
JOIN dbo.Subjects m ON m.SubjectId = s.SubjectId
JOIN dbo.StudentProfiles p ON p.UserId = b.StudentId
ORDER BY s.SlotDate, s.StartTime;

-- 4. Thống kê số lịch đã tạo và đã được đăng ký theo giảng viên
SELECT u.FullName AS GiangVien, COUNT(s.SlotId) AS SoLich, COUNT(b.BookingId) AS DaDangKy
FROM dbo.Users u
LEFT JOIN dbo.Slots s ON s.LecturerId = u.UserId
LEFT JOIN dbo.Bookings b ON b.SlotId = s.SlotId
WHERE u.Role = 'lecturer'
GROUP BY u.UserId, u.FullName;
