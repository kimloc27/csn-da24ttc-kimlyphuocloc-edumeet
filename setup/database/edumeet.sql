/* =====================================================
   CƠ SỞ DỮ LIỆU EDUMEET - SQL SERVER
   Cách dùng: mở file này bằng SSMS rồi nhấn F5.
   Chạy lại nhiều lần cũng không mất dữ liệu đang có.
   ===================================================== */

IF DB_ID(N'EduMeet') IS NULL
    CREATE DATABASE EduMeet;
GO

USE EduMeet;
GO

/* ---------- 1. TẠO BẢNG ---------- */

-- Tài khoản: sinh viên, giảng viên, quản trị viên
IF OBJECT_ID(N'dbo.Users', N'U') IS NULL
CREATE TABLE dbo.Users (
    UserId       INT IDENTITY(1,1) NOT NULL,
    FullName     NVARCHAR(100)     NOT NULL,
    Email        NVARCHAR(150)     NOT NULL,
    PasswordHash VARCHAR(200)      NOT NULL,   -- dạng muối:mã băm, không lưu mật khẩu gốc
    Role         VARCHAR(10)       NOT NULL,
    IsLocked     BIT               NOT NULL CONSTRAINT DF_Users_IsLocked DEFAULT 0,
    Avatar       NVARCHAR(MAX)     NULL,       -- ảnh dạng Base64
    CreatedAt    DATETIME2(0)      NOT NULL CONSTRAINT DF_Users_CreatedAt DEFAULT SYSDATETIME(),
    CONSTRAINT PK_Users PRIMARY KEY (UserId),
    CONSTRAINT UQ_Users_Email UNIQUE (Email),
    CONSTRAINT CK_Users_Role CHECK (Role IN ('student', 'lecturer', 'admin'))
);
GO

-- Hồ sơ sinh viên: mỗi sinh viên có tối đa một hồ sơ (quan hệ 1-1)
IF OBJECT_ID(N'dbo.StudentProfiles', N'U') IS NULL
CREATE TABLE dbo.StudentProfiles (
    UserId       INT           NOT NULL,
    StudentCode  VARCHAR(20)   NOT NULL,
    StudentName  NVARCHAR(100) NOT NULL,
    BirthDate    DATE          NULL,
    Gender       NVARCHAR(10)  NULL,
    ClassName    NVARCHAR(30)  NOT NULL,
    Major        NVARCHAR(100) NOT NULL,
    Phone        CHAR(10)      NOT NULL,
    Birthplace   NVARCHAR(100) NULL,
    Nationality  NVARCHAR(50)  NULL,
    ContactEmail NVARCHAR(150) NULL,
    Address      NVARCHAR(250) NULL,
    CONSTRAINT PK_StudentProfiles PRIMARY KEY (UserId),
    CONSTRAINT UQ_StudentProfiles_Code UNIQUE (StudentCode),
    CONSTRAINT CK_StudentProfiles_Phone CHECK (Phone NOT LIKE '%[^0-9]%'),
    CONSTRAINT FK_StudentProfiles_Users FOREIGN KEY (UserId)
        REFERENCES dbo.Users (UserId) ON DELETE CASCADE
);
GO

-- Khoa
IF OBJECT_ID(N'dbo.Departments', N'U') IS NULL
CREATE TABLE dbo.Departments (
    DepartmentId   INT IDENTITY(1,1) NOT NULL,
    DepartmentName NVARCHAR(100)     NOT NULL,
    CONSTRAINT PK_Departments PRIMARY KEY (DepartmentId),
    CONSTRAINT UQ_Departments_Name UNIQUE (DepartmentName)
);
GO

-- Môn học thuộc khoa
IF OBJECT_ID(N'dbo.Subjects', N'U') IS NULL
CREATE TABLE dbo.Subjects (
    SubjectId    INT IDENTITY(1,1) NOT NULL,
    DepartmentId INT               NOT NULL,
    SubjectName  NVARCHAR(100)     NOT NULL,
    CONSTRAINT PK_Subjects PRIMARY KEY (SubjectId),
    CONSTRAINT UQ_Subjects_Name UNIQUE (DepartmentId, SubjectName),
    CONSTRAINT FK_Subjects_Departments FOREIGN KEY (DepartmentId)
        REFERENCES dbo.Departments (DepartmentId)
);
GO

-- Khung giờ tư vấn do giảng viên tạo
IF OBJECT_ID(N'dbo.Slots', N'U') IS NULL
CREATE TABLE dbo.Slots (
    SlotId     INT IDENTITY(1,1) NOT NULL,
    LecturerId INT               NOT NULL,
    SubjectId  INT               NOT NULL,
    SlotDate   DATE              NOT NULL,
    StartTime  TIME(0)           NOT NULL,
    EndTime    TIME(0)           NOT NULL,
    Place      NVARCHAR(300)     NOT NULL,
    Mode       NVARCHAR(20)      NOT NULL,
    CONSTRAINT PK_Slots PRIMARY KEY (SlotId),
    CONSTRAINT CK_Slots_Time CHECK (StartTime < EndTime),
    CONSTRAINT CK_Slots_Mode CHECK (Mode IN (N'Trực tiếp', N'Trực tuyến')),
    CONSTRAINT FK_Slots_Users FOREIGN KEY (LecturerId)
        REFERENCES dbo.Users (UserId),
    CONSTRAINT FK_Slots_Subjects FOREIGN KEY (SubjectId)
        REFERENCES dbo.Subjects (SubjectId)
);
GO

-- Lượt đăng ký. UNIQUE (SlotId) bảo đảm mỗi khung giờ chỉ có một sinh viên.
IF OBJECT_ID(N'dbo.Bookings', N'U') IS NULL
CREATE TABLE dbo.Bookings (
    BookingId INT IDENTITY(1,1) NOT NULL,
    SlotId    INT               NOT NULL,
    StudentId INT               NOT NULL,
    Content   NVARCHAR(1000)    NOT NULL,
    CreatedAt DATETIME2(0)      NOT NULL CONSTRAINT DF_Bookings_CreatedAt DEFAULT SYSDATETIME(),
    CONSTRAINT PK_Bookings PRIMARY KEY (BookingId),
    CONSTRAINT UQ_Bookings_Slot UNIQUE (SlotId),
    CONSTRAINT FK_Bookings_Slots FOREIGN KEY (SlotId)
        REFERENCES dbo.Slots (SlotId),
    CONSTRAINT FK_Bookings_Students FOREIGN KEY (StudentId)
        REFERENCES dbo.StudentProfiles (UserId)
);
GO

/* ---------- 2. DỮ LIỆU MẪU ---------- */

IF NOT EXISTS (SELECT 1 FROM dbo.Departments)
BEGIN
    INSERT INTO dbo.Departments (DepartmentName) VALUES
        (N'Khoa Công nghệ thông tin'), (N'Khoa Kinh tế'), (N'Khoa Ngoại ngữ'),
        (N'Khoa Cơ khí'), (N'Khoa Điện - Điện tử'), (N'Khoa Sư phạm');

    INSERT INTO dbo.Subjects (DepartmentId, SubjectName)
    SELECT d.DepartmentId, m.SubjectName
    FROM (VALUES
        (N'Khoa Công nghệ thông tin', N'Lập trình Web'),
        (N'Khoa Công nghệ thông tin', N'Cơ sở dữ liệu'),
        (N'Khoa Công nghệ thông tin', N'Cấu trúc dữ liệu và giải thuật'),
        (N'Khoa Công nghệ thông tin', N'Mạng máy tính'),
        (N'Khoa Kinh tế', N'Kinh tế vi mô'),
        (N'Khoa Kinh tế', N'Kinh tế vĩ mô'),
        (N'Khoa Kinh tế', N'Nguyên lý kế toán'),
        (N'Khoa Kinh tế', N'Marketing căn bản'),
        (N'Khoa Ngoại ngữ', N'Ngữ pháp tiếng Anh'),
        (N'Khoa Ngoại ngữ', N'Nghe - Nói'),
        (N'Khoa Ngoại ngữ', N'Đọc - Viết'),
        (N'Khoa Ngoại ngữ', N'Biên - Phiên dịch'),
        (N'Khoa Cơ khí', N'Vẽ kỹ thuật'),
        (N'Khoa Cơ khí', N'Cơ lý thuyết'),
        (N'Khoa Cơ khí', N'Sức bền vật liệu'),
        (N'Khoa Cơ khí', N'Công nghệ chế tạo máy'),
        (N'Khoa Điện - Điện tử', N'Mạch điện'),
        (N'Khoa Điện - Điện tử', N'Điện tử cơ bản'),
        (N'Khoa Điện - Điện tử', N'Kỹ thuật số'),
        (N'Khoa Điện - Điện tử', N'Vi điều khiển'),
        (N'Khoa Sư phạm', N'Tâm lý học giáo dục'),
        (N'Khoa Sư phạm', N'Giáo dục học'),
        (N'Khoa Sư phạm', N'Phương pháp dạy học'),
        (N'Khoa Sư phạm', N'Rèn luyện nghiệp vụ sư phạm')
    ) AS m (DepartmentName, SubjectName)
    JOIN dbo.Departments d ON d.DepartmentName = m.DepartmentName;
END
GO

-- Mật khẩu mẫu: sinh viên và giảng viên 123456, quản trị viên admin123
IF NOT EXISTS (SELECT 1 FROM dbo.Users)
BEGIN
    INSERT INTO dbo.Users (FullName, Email, PasswordHash, Role) VALUES
        (N'Sinh viên Demo', N'demo@gmail.com',
         'afe67cd4ea7e2717fb0f39a474498a76:35adee1d5ebd7934e5954881e03df65a84f547dc0e2e567c0cda48ab6e110c397be65f1145c4fe058c1bc881d530c35d6cdf8375c71db40a2a9e9531975db897', 'student'),
        (N'Nguyễn Văn Minh', N'giangvien@gmail.com',
         'd875a68d8b5db0931c4f695515ab4851:a8e50c65ad98fa7453b5df1981e62644807a8db862d7206cfc88ab955e2c852f738193bff2baf7df8ca3060c843a2234637b07801095b630879dfec95bd252df', 'lecturer'),
        (N'Quản trị viên', N'admin@gmail.com',
         '57d2312a23662511aa6a2c32f378469e:2b2af0cfd04fa594e8da26f74753705e83e8b5ecf49cd0facf41616bffb65693b013dac4f506a43f12144a4c2c020568cb21e22e58718bb0432dfb64d620f521', 'admin');

    INSERT INTO dbo.Slots (LecturerId, SubjectId, SlotDate, StartTime, EndTime, Place, Mode)
    SELECT u.UserId, s.SubjectId, DATEADD(DAY, m.DayOffset, CAST(GETDATE() AS DATE)),
           m.StartTime, m.EndTime, m.Place, m.Mode
    FROM (VALUES
        (N'Lập trình Web', 1, '08:00', '09:00', N'Phòng B21.204', N'Trực tiếp'),
        (N'Cơ sở dữ liệu', 1, '09:30', '10:30', N'Google Meet', N'Trực tuyến'),
        (N'Cấu trúc dữ liệu và giải thuật', 2, '14:00', '15:00', N'Phòng B31.103', N'Trực tiếp')
    ) AS m (SubjectName, DayOffset, StartTime, EndTime, Place, Mode)
    JOIN dbo.Subjects s ON s.SubjectName = m.SubjectName
    JOIN dbo.Users u ON u.Email = N'giangvien@gmail.com';
END
GO

PRINT N'Đã tạo xong cơ sở dữ liệu EduMeet.';
GO
