-- Chạy file này sẽ xóa database Do_An_4 đang có rồi tạo lại từ đầu.
-- Chạy bằng sqlcmd thì cần thêm: -I -f 65001
USE master;
GO

-- Xóa database cũ nếu đang bị lỗi dở dang
IF EXISTS (SELECT * FROM sys.databases WHERE name = 'Do_An_4')
BEGIN
    ALTER DATABASE Do_An_4 SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
    DROP DATABASE Do_An_4;
END
GO

CREATE DATABASE Do_An_4;
GO

USE Do_An_4;
GO

-- =============================================
-- 1. TẠO CÁC BẢNG DANH MỤC (CƠ BẢN)
-- =============================================

CREATE TABLE Roles (
    RoleID INT IDENTITY(1,1) PRIMARY KEY,
    RoleName NVARCHAR(50) NOT NULL UNIQUE,
    Description NVARCHAR(255),
    IsActive BIT NOT NULL DEFAULT 1,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

CREATE TABLE Categories (
    CategoryID INT IDENTITY(1,1) PRIMARY KEY,
    CategoryName NVARCHAR(100) NOT NULL UNIQUE,
    Description NVARCHAR(255) NULL,
    IsActive BIT NOT NULL DEFAULT 1,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

CREATE TABLE Locations (
    LocationID INT IDENTITY(1,1) PRIMARY KEY,
    LocationName NVARCHAR(150) NOT NULL,
    Description NVARCHAR(255) NULL,
    Building NVARCHAR(100) NULL,
    Floor NVARCHAR(50) NULL,
    Latitude DECIMAL(10,7) NULL,
    Longitude DECIMAL(10,7) NULL,
    IsActive BIT NOT NULL DEFAULT 1,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

-- =============================================
-- 2. TẠO BẢNG NGƯỜI DÙNG & KHO LƯU TRỮ
-- =============================================

CREATE TABLE Users (
    UserID INT IDENTITY(1,1) PRIMARY KEY,
    RoleID INT NOT NULL,
    StudentCode VARCHAR(20) NULL, -- Đã bỏ UNIQUE ở đây để tránh lỗi NULL duplicate
    FullName NVARCHAR(100) NOT NULL,
    Email VARCHAR(100) NOT NULL UNIQUE,
    Phone VARCHAR(15) NULL,
    PasswordHash VARCHAR(255) NOT NULL,
    AvatarURL VARCHAR(500) NULL,
    Department NVARCHAR(100) NULL,
    ClassName NVARCHAR(100) NULL,
    IsActive BIT NOT NULL DEFAULT 1,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    UpdatedAt DATETIME2 NULL,
    CONSTRAINT FK_Users_Roles FOREIGN KEY (RoleID) REFERENCES Roles(RoleID)
);
GO

-- Tạo UNIQUE Index cho StudentCode nhưng BỎ QUA các giá trị NULL
CREATE UNIQUE NONCLUSTERED INDEX UQ_Users_StudentCode 
ON Users(StudentCode) 
WHERE StudentCode IS NOT NULL;
GO

CREATE TABLE StorageLocations (
    StorageLocationID INT IDENTITY(1,1) PRIMARY KEY,
    StorageName NVARCHAR(100) NOT NULL,
    LocationDescription NVARCHAR(255) NULL,
    Capacity INT NULL,
    CurrentQuantity INT NOT NULL DEFAULT 0,
    ResponsibleUserID INT NULL,
    IsActive BIT NOT NULL DEFAULT 1,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT FK_Storage_Responsible FOREIGN KEY (ResponsibleUserID) REFERENCES Users(UserID),
    CONSTRAINT CK_Storage_Capacity CHECK (Capacity IS NULL OR Capacity >= 0),
    CONSTRAINT CK_Storage_CurrentQuantity CHECK (CurrentQuantity >= 0)
);
GO

-- =============================================
-- 3. CÁC BẢNG QUẢN LÝ BÁO CÁO & VẬT PHẨM
-- =============================================

CREATE TABLE LostReports (
    LostReportID INT IDENTITY(1,1) PRIMARY KEY,
    UserID INT NOT NULL,
    CategoryID INT NOT NULL,
    LocationID INT NULL,
    Title NVARCHAR(200) NOT NULL,
    Description NVARCHAR(MAX) NULL,
    LostDate DATETIME2 NOT NULL,
    DistinguishingFeatures NVARCHAR(MAX) NULL,
    RewardAmount DECIMAL(12,2) NULL,
    Status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    ApprovedBy INT NULL,
    ApprovedAt DATETIME2 NULL,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    UpdatedAt DATETIME2 NULL,
    CONSTRAINT FK_LostReports_User FOREIGN KEY (UserID) REFERENCES Users(UserID),
    CONSTRAINT FK_LostReports_Category FOREIGN KEY (CategoryID) REFERENCES Categories(CategoryID),
    CONSTRAINT FK_LostReports_Location FOREIGN KEY (LocationID) REFERENCES Locations(LocationID),
    CONSTRAINT FK_LostReports_ApprovedBy FOREIGN KEY (ApprovedBy) REFERENCES Users(UserID),
    CONSTRAINT CK_LostReports_Status CHECK (Status IN ('PENDING', 'APPROVED', 'REJECTED', 'FOUND', 'CLOSED'))
);
GO

CREATE TABLE Items (
    ItemID INT IDENTITY(1,1) PRIMARY KEY,
    CategoryID INT NOT NULL,
    LocationID INT NULL,
    ItemName NVARCHAR(200) NOT NULL,
    Description NVARCHAR(MAX) NULL,
    IdentifyingFeatures NVARCHAR(MAX) NULL,
    FoundDate DATETIME2 NOT NULL,
    Status VARCHAR(30) NOT NULL DEFAULT 'FOUND',
    StorageLocationID INT NULL,
    TrackingCode VARCHAR(50) NOT NULL UNIQUE,
    ReceivedAt DATETIME2 NULL,
    ReceivedBy INT NULL,
    ReturnedAt DATETIME2 NULL,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    UpdatedAt DATETIME2 NULL,
    CONSTRAINT FK_Items_Category FOREIGN KEY (CategoryID) REFERENCES Categories(CategoryID),
    CONSTRAINT FK_Items_Location FOREIGN KEY (LocationID) REFERENCES Locations(LocationID),
    CONSTRAINT FK_Items_StorageLocation FOREIGN KEY (StorageLocationID) REFERENCES StorageLocations(StorageLocationID),
    CONSTRAINT FK_Items_ReceivedBy FOREIGN KEY (ReceivedBy) REFERENCES Users(UserID),
    CONSTRAINT CK_Items_Status CHECK (Status IN ('FOUND', 'RECEIVED', 'STORED', 'VERIFYING', 'CLAIMED', 'RETURNED', 'EXPIRED', 'DISPOSED'))
);
GO

CREATE TABLE FoundReports (
    FoundReportID INT IDENTITY(1,1) PRIMARY KEY,
    ItemID INT NOT NULL,
    FoundByUserID INT NOT NULL,
    ReportDescription NVARCHAR(MAX) NULL,
    ReportedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    Status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    ApprovedBy INT NULL,
    ApprovedAt DATETIME2 NULL,
    CONSTRAINT FK_FoundReports_Item FOREIGN KEY (ItemID) REFERENCES Items(ItemID),
    CONSTRAINT FK_FoundReports_FoundBy FOREIGN KEY (FoundByUserID) REFERENCES Users(UserID),
    CONSTRAINT FK_FoundReports_ApprovedBy FOREIGN KEY (ApprovedBy) REFERENCES Users(UserID),
    CONSTRAINT CK_FoundReports_Status CHECK (Status IN ('PENDING', 'APPROVED', 'REJECTED', 'RECEIVED', 'CLOSED'))
);
GO

CREATE TABLE ItemImages (
    ImageID INT IDENTITY(1,1) PRIMARY KEY,
    ItemID INT NULL,
    LostReportID INT NULL,
    ImageURL VARCHAR(500) NOT NULL,
    IsPrimary BIT NOT NULL DEFAULT 0,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT FK_ItemImages_Item FOREIGN KEY (ItemID) REFERENCES Items(ItemID),
    CONSTRAINT FK_ItemImages_LostReport FOREIGN KEY (LostReportID) REFERENCES LostReports(LostReportID),
    CONSTRAINT CK_ItemImages_Reference CHECK (ItemID IS NOT NULL OR LostReportID IS NOT NULL)
);
GO

CREATE TABLE Claims (
    ClaimID INT IDENTITY(1,1) PRIMARY KEY,
    ItemID INT NOT NULL,
    UserID INT NOT NULL,
    ClaimReason NVARCHAR(MAX) NULL,
    OwnershipEvidence NVARCHAR(MAX) NULL,
    Status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    SubmittedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    ReviewedBy INT NULL,
    ReviewedAt DATETIME2 NULL,
    RejectionReason NVARCHAR(MAX) NULL,
    CONSTRAINT FK_Claims_Item FOREIGN KEY (ItemID) REFERENCES Items(ItemID),
    CONSTRAINT FK_Claims_User FOREIGN KEY (UserID) REFERENCES Users(UserID),
    CONSTRAINT FK_Claims_ReviewedBy FOREIGN KEY (ReviewedBy) REFERENCES Users(UserID),
    CONSTRAINT CK_Claims_Status CHECK (Status IN ('PENDING', 'VERIFYING', 'APPROVED', 'REJECTED', 'CANCELLED'))
);
GO

CREATE TABLE ClaimVerifications (
    VerificationID INT IDENTITY(1,1) PRIMARY KEY,
    ClaimID INT NOT NULL,
    VerifiedBy INT NOT NULL,
    VerificationMethod NVARCHAR(100) NULL,
    VerificationNotes NVARCHAR(MAX) NULL,
    Result VARCHAR(30) NOT NULL,
    VerifiedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT FK_Verification_Claim FOREIGN KEY (ClaimID) REFERENCES Claims(ClaimID),
    CONSTRAINT FK_Verification_User FOREIGN KEY (VerifiedBy) REFERENCES Users(UserID),
    CONSTRAINT CK_Verification_Result CHECK (Result IN ('MATCHED', 'NOT_MATCHED', 'NEED_MORE_INFO'))
);
GO

CREATE TABLE Returns (
    ReturnID INT IDENTITY(1,1) PRIMARY KEY,
    ItemID INT NOT NULL,
    ClaimID INT NOT NULL,
    ReturnedToUserID INT NOT NULL,
    HandledByUserID INT NOT NULL,
    ReturnDate DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    ReturnMethod NVARCHAR(100) NULL,
    ReceiverSignatureURL VARCHAR(500) NULL,
    Notes NVARCHAR(MAX) NULL,
    CONSTRAINT FK_Returns_Item FOREIGN KEY (ItemID) REFERENCES Items(ItemID),
    CONSTRAINT FK_Returns_Claim FOREIGN KEY (ClaimID) REFERENCES Claims(ClaimID),
    CONSTRAINT FK_Returns_Receiver FOREIGN KEY (ReturnedToUserID) REFERENCES Users(UserID),
    CONSTRAINT FK_Returns_Handler FOREIGN KEY (HandledByUserID) REFERENCES Users(UserID)
);
GO

CREATE TABLE MatchSuggestions (
    MatchID INT IDENTITY(1,1) PRIMARY KEY,
    LostReportID INT NOT NULL,
    ItemID INT NOT NULL,
    MatchScore DECIMAL(5,2) NULL,
    Reason NVARCHAR(MAX) NULL,
    Status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT FK_Match_LostReport FOREIGN KEY (LostReportID) REFERENCES LostReports(LostReportID),
    CONSTRAINT FK_Match_Item FOREIGN KEY (ItemID) REFERENCES Items(ItemID),
    CONSTRAINT CK_Match_Score CHECK (MatchScore >= 0 AND MatchScore <= 100),
    CONSTRAINT CK_Match_Status CHECK (Status IN ('PENDING', 'CONFIRMED', 'REJECTED'))
);
GO

CREATE TABLE Notifications (
    NotificationID INT IDENTITY(1,1) PRIMARY KEY,
    UserID INT NOT NULL,
    Title NVARCHAR(200) NOT NULL,
    Message NVARCHAR(MAX) NOT NULL,
    NotificationType VARCHAR(50) NULL,
    RelatedID INT NULL,
    IsRead BIT NOT NULL DEFAULT 0,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT FK_Notifications_User FOREIGN KEY (UserID) REFERENCES Users(UserID)
);
GO

CREATE TABLE Reports (
    ReportID INT IDENTITY(1,1) PRIMARY KEY,
    ReportedByUserID INT NOT NULL,
    TargetUserID INT NULL,
    ItemID INT NULL,
    LostReportID INT NULL,
    FoundReportID INT NULL,
    Reason NVARCHAR(MAX) NOT NULL,
    Status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    HandledBy INT NULL,
    HandledAt DATETIME2 NULL,
    Resolution NVARCHAR(MAX) NULL,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT FK_Reports_ReportedBy FOREIGN KEY (ReportedByUserID) REFERENCES Users(UserID),
    CONSTRAINT FK_Reports_TargetUser FOREIGN KEY (TargetUserID) REFERENCES Users(UserID),
    CONSTRAINT FK_Reports_Item FOREIGN KEY (ItemID) REFERENCES Items(ItemID),
    CONSTRAINT FK_Reports_LostReport FOREIGN KEY (LostReportID) REFERENCES LostReports(LostReportID),
    CONSTRAINT FK_Reports_FoundReport FOREIGN KEY (FoundReportID) REFERENCES FoundReports(FoundReportID),
    CONSTRAINT FK_Reports_HandledBy FOREIGN KEY (HandledBy) REFERENCES Users(UserID),
    CONSTRAINT CK_Reports_Status CHECK (Status IN ('PENDING', 'PROCESSING', 'RESOLVED', 'REJECTED'))
);
GO

CREATE TABLE AuditLogs (
    LogID BIGINT IDENTITY(1,1) PRIMARY KEY,
    UserID INT NULL,
    Action VARCHAR(100) NOT NULL,
    EntityName VARCHAR(100) NULL,
    EntityID INT NULL,
    OldValue NVARCHAR(MAX) NULL,
    NewValue NVARCHAR(MAX) NULL,
    IPAddress VARCHAR(45) NULL,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT FK_AuditLogs_User FOREIGN KEY (UserID) REFERENCES Users(UserID)
);
GO

-- =============================================
-- 4. CHÈN DỮ LIỆU MẪU
-- =============================================

INSERT INTO Roles (RoleName, Description) VALUES
(N'Student', N'Sinh viên'),
(N'Staff', N'Nhân viên tiếp nhận đồ thất lạc'),
(N'Admin', N'Quản trị viên hệ thống');
GO

INSERT INTO Categories (CategoryName) VALUES
(N'Điện thoại'), (N'Laptop'), (N'Máy tính bảng'), (N'Tai nghe'), (N'Ví'),
(N'Chìa khóa'), (N'Giấy tờ'), (N'Sách'), (N'Ba lô'), (N'Quần áo'),
(N'Đồng hồ'), (N'Phụ kiện'), (N'Khác');
GO

INSERT INTO Locations (LocationName, Building, Floor) VALUES
(N'Thư viện', N'Tòa A', N'Tầng 1'),
(N'Căng tin', N'Tòa B', N'Tầng 1'),
(N'Sân bóng', NULL, NULL),
(N'Sân trường', NULL, NULL),
(N'Ký túc xá', N'Tòa C', N'Tầng 1'),
(N'Bãi gửi xe', NULL, NULL),
(N'Tòa A', N'Tòa A', NULL),
(N'Tòa B', N'Tòa B', NULL),
(N'Tòa C', N'Tòa C', NULL);
GO

-- Mật khẩu mẫu của cả 5 tài khoản là 123456. Lần đăng nhập đầu tiên backend sẽ tự băm (scrypt) và ghi đè.
INSERT INTO Users (RoleID, StudentCode, FullName, Email, Phone, PasswordHash, Department, ClassName) VALUES 
(1, 'SV001', N'Nguyễn Văn An', 'an.nv@student.edu.vn', '0912345678', '123456', N'Công nghệ thông tin', N'CNTT1-K62'),
(1, 'SV002', N'Trần Thị Bích', 'bich.tt@student.edu.vn', '0923456789', '123456', N'Kinh tế', N'KT2-K63'),
(1, 'SV003', N'Lê Hoàng Cường', 'cuong.lh@student.edu.vn', '0934567890', '123456', N'Ngoại ngữ', N'NNA1-K61'),
(2, NULL, N'Phạm Văn Dũng', 'dung.pv@staff.edu.vn', '0945678901', '123456', N'Phòng Quản lý KTX', NULL),
(3, NULL, N'Vũ Thị Quản Trị', 'admin@edu.vn', '0956789012', '123456', N'Phòng CNTT', NULL);
GO

INSERT INTO StorageLocations (StorageName, LocationDescription, Capacity, CurrentQuantity, ResponsibleUserID) VALUES 
(N'Kho Phòng Bảo vệ Tòa A', N'Tầng 1 Tòa A, cạnh cổng chính', 50, 2, 4),
(N'Kho Văn phòng KTX', N'Phòng 101 Tòa C', 30, 1, 4);
GO

INSERT INTO LostReports (UserID, CategoryID, LocationID, Title, Description, LostDate, DistinguishingFeatures, RewardAmount, Status, ApprovedBy, ApprovedAt) VALUES 
(1, 1, 1, N'Mất điện thoại iPhone 13 Pro', N'Quên trên bàn học khu tự học tầng 1', '2026-03-01 10:30:00', N'Ốp lưng màu xanh lá, màn hình nứt nhẹ góc dưới', 500000.00, 'APPROVED', 4, '2026-03-01 11:00:00'),
(2, 5, 2, N'Rơi ví tiền màu nâu', N'Rơi lúc ăn trưa tại căng tin', '2026-03-02 12:15:00', N'Ví da nam, bên trong có CCCD tên Trần Thị Bích và 200k', 0.00, 'APPROVED', 4, '2026-03-02 13:00:00'),
(3, 6, 6, N'Mất chùm chìa khóa xe máy', N'Đánh rơi ở bãi xe sinh viên', '2026-03-03 08:00:00', N'Chùm 3 chìa có móc khóa hình Doraemon', 0.00, 'PENDING', NULL, NULL);
GO

INSERT INTO Items (CategoryID, LocationID, ItemName, Description, IdentifyingFeatures, FoundDate, Status, StorageLocationID, TrackingCode, ReceivedAt, ReceivedBy) VALUES 
(1, 1, N'Điện thoại iPhone màu xanh', N'Nhặt được trên bàn thư viện', N'Màn hình có vỡ góc, ốp xanh', '2026-03-01 10:45:00', 'STORED', 1, 'TRK-20260301-01', '2026-03-01 11:30:00', 4),
(5, 2, N'Ví da màu nâu', N'Quên trên bàn ăn căng tin', N'Có giấy tờ tùy thân', '2026-03-02 12:30:00', 'RECEIVED', 1, 'TRK-20260302-02', '2026-03-02 14:00:00', 4);
GO

INSERT INTO FoundReports (ItemID, FoundByUserID, ReportDescription, ReportedAt, Status, ApprovedBy, ApprovedAt) VALUES 
(1, 3, N'Tôi nhặt được máy ở khu tự học thư viện và đã giao cho bảo vệ', '2026-03-01 10:50:00', 'APPROVED', 4, '2026-03-01 11:30:00'),
(2, 1, N'Nhặt được ví ở căng tin tòa B', '2026-03-02 12:40:00', 'APPROVED', 4, '2026-03-02 14:00:00');
GO

INSERT INTO ItemImages (ItemID, LostReportID, ImageURL, IsPrimary) VALUES 
(1, NULL, '/uploads/items/iphone13_front.jpg', 1),
(NULL, 1, '/uploads/lost/iphone13_back.jpg', 1),
(2, NULL, '/uploads/items/wallet_brown.jpg', 1);
GO

INSERT INTO MatchSuggestions (LostReportID, ItemID, MatchScore, Reason, Status) VALUES 
(1, 1, 92.50, N'Trùng khớp Danh mục (Điện thoại), Địa điểm (Thư viện) và đặc điểm ốp lưng màu xanh', 'CONFIRMED'),
(2, 2, 85.00, N'Trùng khớp Danh mục (Ví) và Địa điểm (Căng tin)', 'PENDING');
GO

INSERT INTO Claims (ItemID, UserID, ClaimReason, OwnershipEvidence, Status, SubmittedAt, ReviewedBy, ReviewedAt) VALUES 
(1, 1, N'Đây là điện thoại tôi làm rơi sáng nay', N'Cung cấp mật khẩu mở khóa màn hình là 123456 và số IMEI', 'APPROVED', '2026-03-01 14:00:00', 4, '2026-03-01 15:00:00');
GO

INSERT INTO ClaimVerifications (ClaimID, VerifiedBy, VerificationMethod, VerificationNotes, Result) VALUES 
(1, 4, N'Mở khóa trực tiếp', N'Sinh viên nhập đúng mật khẩu màn hình trước mặt cán bộ', 'MATCHED');
GO

INSERT INTO Returns (ItemID, ClaimID, ReturnedToUserID, HandledByUserID, ReturnDate, ReturnMethod, Notes) VALUES 
(1, 1, 1, 4, '2026-03-01 15:30:00', N'Nhận trực tiếp tại văn phòng', N'Sinh viên đã kiểm tra lại máy và ký xác nhận');
GO

-- Chạy riêng đoạn lệnh chèn Notifications này
INSERT INTO Notifications (UserID, Title, Message, NotificationType, RelatedID, IsRead) 
VALUES 
(1, N'Bài đăng đã được duyệt', N'Bài đăng báo mất Điện thoại của bạn đã được quản trị viên phê duyệt.', 'LOST_REPORT_APPROVED', 1, 1),
(1, N'Tìm thấy món đồ phù hợp', N'Hệ thống phát hiện một vật phẩm có khả năng là của bạn. Vui lòng kiểm tra!', 'MATCH_FOUND', 1, 0),
(2, N'Bài đăng đã được duyệt', N'Bài đăng báo mất Ví tiền của bạn đã được phê duyệt.', 'LOST_REPORT_APPROVED', 2, 0);
GO

INSERT INTO Reports (ReportedByUserID, TargetUserID, LostReportID, Reason, Status) VALUES 
(2, 3, 3, N'Bài đăng chứa thông tin không chính xác hoặc cố tình spam', 'PENDING');
GO

INSERT INTO AuditLogs (UserID, Action, EntityName, EntityID, OldValue, NewValue, IPAddress) VALUES 
(4, 'APPROVE_LOST_REPORT', 'LostReports', 1, 'Status: PENDING', 'Status: APPROVED', '192.168.1.15'),
(4, 'CREATE_RETURN', 'Returns', 1, NULL, 'ReturnID: 1', '192.168.1.15');
GO

-- 1. Bảng danh mục riêng cho rao vặt (Ví dụ: Đồ dùng học tập, Sách cũ, Đồ điện tử, Nội thất KTX, Pass phòng/Ở ghép)
CREATE TABLE ClassifiedCategories (
    ClassifiedCategoryID INT IDENTITY(1,1) PRIMARY KEY,
    CategoryName NVARCHAR(100) NOT NULL UNIQUE,
    Description NVARCHAR(255) NULL,
    IsActive BIT NOT NULL DEFAULT 1,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

-- 2. Bảng tin rao vặt chính (Có tích hợp quản lý thời gian và hạn định)
CREATE TABLE ClassifiedPosts (
    PostID INT IDENTITY(1,1) PRIMARY KEY,
    UserID INT NOT NULL,                          -- Người đăng tin (Sinh viên)
    ClassifiedCategoryID INT NOT NULL,
    LocationID INT NULL,                          -- Địa điểm/Khu vực KTX liên quan (liên kết bảng Locations sẵn có)
    Title NVARCHAR(200) NOT NULL,
    Description NVARCHAR(MAX) NULL,
    Price DECIMAL(12,2) NULL,                     -- Giá tiền (nếu bán hoặc cho thuê phòng, NULL nếu cho tặng/thỏa thuận)
    PostType VARCHAR(30) NOT NULL DEFAULT 'SELL', -- 'SELL' (Bán/Thanh lý), 'BUY' (Cần mua), 'RENT' (Cho thuê/Pass phòng), 'ROOMMATE' (Tìm ở ghép)
    ContactPhone VARCHAR(15) NULL,
    ContactZalo VARCHAR(50) NULL,
    
    -- Quản lý mốc thời gian & Hạn định
    PostExpiryDate DATETIME2 NULL,                -- Hạn đăng tải / Hạn hiển thị bài viết trên hệ thống
    DeliveryDeadline DATETIME2 NULL,              -- Hạn giao việc / Hạn hoàn thành giao dịch (nếu có nhận việc)
    AssignedToUserID INT NULL,                    -- Sinh viên nhận thực hiện giao dịch / nhận việc hộ (nếu có)
    AcceptedAt DATETIME2 NULL,                    -- Thời điểm có người nhận việc
    
    Status VARCHAR(30) NOT NULL DEFAULT 'PENDING', -- 'PENDING', 'APPROVED', 'REJECTED', 'IN_PROGRESS', 'SOLD', 'EXPIRED', 'CLOSED'
    ApprovedBy INT NULL,                          -- Nhân viên/Admin duyệt bài
    ApprovedAt DATETIME2 NULL,
    ViewCount INT NOT NULL DEFAULT 0,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    UpdatedAt DATETIME2 NULL,
    
    CONSTRAINT FK_ClassifiedPosts_User FOREIGN KEY (UserID) REFERENCES Users(UserID),
    CONSTRAINT FK_ClassifiedPosts_Category FOREIGN KEY (ClassifiedCategoryID) REFERENCES ClassifiedCategories(ClassifiedCategoryID),
    CONSTRAINT FK_ClassifiedPosts_Location FOREIGN KEY (LocationID) REFERENCES Locations(LocationID),
    CONSTRAINT FK_ClassifiedPosts_ApprovedBy FOREIGN KEY (ApprovedBy) REFERENCES Users(UserID),
    CONSTRAINT FK_ClassifiedPosts_AssignedUser FOREIGN KEY (AssignedToUserID) REFERENCES Users(UserID),
    CONSTRAINT CK_ClassifiedPosts_Type CHECK (PostType IN ('SELL', 'BUY', 'RENT', 'ROOMMATE', 'DELIVERY', 'SERVICES', 'HELP', 'FREE_GIVEAWAY')),
    CONSTRAINT CK_ClassifiedPosts_Status CHECK (Status IN ('PENDING', 'APPROVED', 'REJECTED', 'IN_PROGRESS', 'SOLD', 'EXPIRED', 'CLOSED'))
);
GO

-- 3. Bảng hình ảnh cho tin rao vặt
CREATE TABLE ClassifiedImages (
    ImageID INT IDENTITY(1,1) PRIMARY KEY,
    PostID INT NOT NULL,
    ImageURL VARCHAR(500) NOT NULL,
    IsPrimary BIT NOT NULL DEFAULT 0,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT FK_ClassifiedImages_Post FOREIGN KEY (PostID) REFERENCES ClassifiedPosts(PostID) ON DELETE CASCADE
);
GO

-- 4. Bảng bình luận / hỏi đáp trong bài rao vặt
CREATE TABLE ClassifiedComments (
    CommentID INT IDENTITY(1,1) PRIMARY KEY,
    PostID INT NOT NULL,
    UserID INT NOT NULL,
    CommentText NVARCHAR(MAX) NOT NULL,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT FK_ClassifiedComments_Post FOREIGN KEY (PostID) REFERENCES ClassifiedPosts(PostID) ON DELETE CASCADE,
    CONSTRAINT FK_ClassifiedComments_User FOREIGN KEY (UserID) REFERENCES Users(UserID)
);
GO

-- 5. Cập nhật liên kết bảng Reports sẵn có để hỗ trợ báo cáo vi phạm bài rao vặt
ALTER TABLE Reports ADD PostID INT NULL;
GO
ALTER TABLE Reports ADD CONSTRAINT FK_Reports_ClassifiedPost FOREIGN KEY (PostID) REFERENCES ClassifiedPosts(PostID);
GO

-- 6. Bảng tin nhắn giữa người dùng (chat)
CREATE TABLE Messages (
    MessageID INT IDENTITY(1,1) PRIMARY KEY,
    SenderID INT NOT NULL,
    ReceiverID INT NOT NULL,
    Content NVARCHAR(MAX) NOT NULL,
    IsRead BIT NOT NULL DEFAULT 0,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT FK_Messages_Sender FOREIGN KEY (SenderID) REFERENCES Users(UserID),
    CONSTRAINT FK_Messages_Receiver FOREIGN KEY (ReceiverID) REFERENCES Users(UserID)
);
GO


-- =============================================
-- DỮ LIỆU MẪU (SEED DATA) CHO MODULE RAO VẶT
-- =============================================

-- Danh mục giao vặt
INSERT INTO ClassifiedCategories (CategoryName, Description) VALUES
(N'Giao nhận đồ ăn / Nước uống', N'Nhờ mua hoặc ship cơm, trà sữa, đồ ăn vặt...'),
(N'Chuyển phát tài liệu', N'Lấy hộ sách, tài liệu quán photo, bưu phẩm...'),
(N'Đi chợ / Mua đồ hộ', N'Nhờ mua đồ tạp hóa, văn phòng phẩm...'),
(N'Dịch vụ KTX', N'Giặt ủi, dọn phòng, bưng bê chuyển đồ...'),
(N'Khác (Sự kiện, Điểm danh hộ)', N'Các công việc vặt khác...');
GO

-- Bài đăng giao vặt mẫu
INSERT INTO ClassifiedPosts (UserID, ClassifiedCategoryID, LocationID, Title, Description, Price, PostType, PostExpiryDate, DeliveryDeadline, Status, ApprovedBy, ApprovedAt) VALUES 
(2, 1, 7, N'Nhờ mua suất cơm rang cổng trường ship qua Tòa A', N'Mình đang kẹt trên Thư viện Tòa A chưa xuống được, bạn nào tiện đi ăn mua giúp mình 1 suất cơm rang dưa bò mang lên Thư viện với nhé. Tiền cơm mình chuyển khoản.', 15000.00, 'DELIVERY', NULL, NULL, 'APPROVED', 1, SYSDATETIME()),
(3, 2, 1, N'Lấy hộ tệp tài liệu ở quán photo cổng chính mang lên Thư viện', N'Mình đã in sẵn tập đề cương 50 trang ở quán photo cổng chính. Cần người lấy hộ mang lên phòng đọc.', 10000.00, 'DELIVERY', NULL, NULL, 'APPROVED', 1, SYSDATETIME()),
(1, 4, 5, N'Nhờ lấy bưu phẩm Shopee trước cổng KTX Tòa C', N'Shipper vừa gọi giao hàng nhưng mình đang học. Bạn nào ở Tòa C ra cổng lấy giúp mình gói hàng nhỏ nhé.', 10000.00, 'HELP', NULL, NULL, 'APPROVED', 1, SYSDATETIME());
GO

-- Hình ảnh giao vặt mẫu
INSERT INTO ClassifiedImages (PostID, ImageURL, IsPrimary) VALUES 
(1, 'https://images.unsplash.com/photo-1512058564366-18510be2db19?auto=format&fit=crop&w=600&q=80', 1),
(2, 'https://images.unsplash.com/photo-1568667256549-094345857637?auto=format&fit=crop&w=600&q=80', 1),
(3, 'https://images.unsplash.com/photo-1580674285054-bed31e145f59?auto=format&fit=crop&w=600&q=80', 1);
GO

-- Bình luận mẫu trên bài giao vặt
INSERT INTO ClassifiedComments (PostID, UserID, CommentText) VALUES 
(1, 3, N'Mình đang tiện đường lên Thư viện, mình nhận nhé!');
GO

-- =============================================
-- 5. DỮ LIỆU MẪU BỔ SUNG (khoảng 20-45 dòng mỗi bảng)
-- =============================================
-- Chỉ thêm dữ liệu, không sửa nội dung đang có. Mọi mốc thời gian tính lùi từ lúc chạy.
-- Chạy lại lần hai sẽ tự bỏ qua. Bảng Roles giữ 3 vai trò vì backend gắn cứng RoleID 1, 2, 3.
-- Tài khoản mẫu: SV004 đến SV021 và 2 nhân viên, mật khẩu đều là 123456.
SET NOCOUNT ON;
SET XACT_ABORT ON;

IF EXISTS (SELECT 1 FROM Users WHERE Email = 'dat.nt@student.edu.vn')
BEGIN
    PRINT N'Dữ liệu mẫu bổ sung đã có, bỏ qua.';
    RETURN;
END;

BEGIN TRANSACTION;

DECLARE @now DATETIME2 = SYSDATETIME();

-- ---------- Người dùng ----------
INSERT INTO Users (RoleID, StudentCode, FullName, Email, Phone, PasswordHash, Department, ClassName, CreatedAt)
SELECT v.RoleID, v.Code, v.FullName, v.Email, v.Phone, '123456', v.Dept, v.Class, DATEADD(DAY, -v.D, @now)
FROM (VALUES
(1, 'SV004', N'Nguyễn Tiến Đạt', 'dat.nt@student.edu.vn', '0900000004', N'Công nghệ thông tin', N'CNTT1-K62', 120),
(1, 'SV005', N'Phạm Thu Hà', 'ha.pt@student.edu.vn', '0900000005', N'Công nghệ thông tin', N'CNTT2-K62', 118),
(1, 'SV006', N'Đỗ Minh Khang', 'khang.dm@student.edu.vn', '0900000006', N'Công nghệ thông tin', N'CNTT1-K63', 115),
(1, 'SV007', N'Hoàng Ngọc Linh', 'linh.hn@student.edu.vn', '0900000007', N'Kinh tế', N'KT1-K63', 112),
(1, 'SV008', N'Bùi Quang Huy', 'huy.bq@student.edu.vn', '0900000008', N'Kinh tế', N'KT2-K63', 110),
(1, 'SV009', N'Vũ Thị Mai', 'mai.vt@student.edu.vn', '0900000009', N'Ngoại ngữ', N'NNA1-K61', 108),
(1, 'SV010', N'Đặng Văn Nam', 'nam.dv@student.edu.vn', '0900000010', N'Cơ khí', N'CK1-K62', 105),
(1, 'SV011', N'Lương Khánh Ngân', 'ngan.lk@student.edu.vn', '0900000011', N'Ngoại ngữ', N'NNA2-K62', 102),
(1, 'SV012', N'Trịnh Đức Phúc', 'phuc.td@student.edu.vn', '0900000012', N'Điện - Điện tử', N'DDT1-K62', 100),
(1, 'SV013', N'Ngô Bảo Quyên', 'quyen.nb@student.edu.vn', '0900000013', N'May thời trang', N'MTT1-K63', 98),
(1, 'SV014', N'Mai Xuân Sơn', 'son.mx@student.edu.vn', '0900000014', N'Cơ khí', N'CK2-K63', 95),
(1, 'SV015', N'Tạ Phương Thảo', 'thao.tp@student.edu.vn', '0900000015', N'Kinh tế', N'KT1-K64', 92),
(1, 'SV016', N'Cao Anh Tuấn', 'tuan.ca@student.edu.vn', '0900000016', N'Điện - Điện tử', N'DDT2-K63', 90),
(1, 'SV017', N'Đinh Hải Yến', 'yen.dh@student.edu.vn', '0900000017', N'Ngoại ngữ', N'NNA1-K64', 85),
(1, 'SV018', N'Phan Gia Bảo', 'bao.pg@student.edu.vn', '0900000018', N'Công nghệ thông tin', N'CNTT1-K64', 80),
(1, 'SV019', N'Lý Thanh Trúc', 'truc.lt@student.edu.vn', '0900000019', N'May thời trang', N'MTT2-K64', 78),
(1, 'SV020', N'Hà Việt Long', 'long.hv@student.edu.vn', '0900000020', N'Công nghệ thông tin', N'CNTT2-K64', 75),
(1, 'SV021', N'Chu Diệu Nhi', 'nhi.cd@student.edu.vn', '0900000021', N'Kinh tế', N'KT2-K64', 70),
(2, NULL, N'Nguyễn Thị Hòa', 'hoa.nt@staff.edu.vn', '0900000031', N'Phòng Công tác sinh viên', NULL, 130),
(2, NULL, N'Trần Văn Lực', 'luc.tv@staff.edu.vn', '0900000032', N'Tổ Bảo vệ', NULL, 130)
) v(RoleID, Code, FullName, Email, Phone, Dept, Class, D);

DECLARE @staffA INT = (SELECT UserID FROM Users WHERE Email = 'hoa.nt@staff.edu.vn');
DECLARE @staffB INT = (SELECT UserID FROM Users WHERE Email = 'luc.tv@staff.edu.vn');

-- ---------- Danh mục, địa điểm, kho ----------
INSERT INTO Categories (CategoryName, Description)
SELECT v.N, v.D FROM (VALUES
(N'Kính mắt', N'Kính cận, kính râm, hộp kính'),
(N'Bình nước', N'Bình giữ nhiệt, cốc cá nhân'),
(N'Ô dù', N'Ô gấp, ô dài, áo mưa'),
(N'Mũ bảo hiểm', N'Mũ bảo hiểm xe máy, xe đạp điện'),
(N'Trang sức', N'Nhẫn, vòng, dây chuyền'),
(N'Máy ảnh', N'Máy ảnh, ống kính, thẻ nhớ'),
(N'Máy tính cầm tay', N'Máy tính bỏ túi dùng trong phòng thi')
) v(N, D) WHERE NOT EXISTS (SELECT 1 FROM Categories c WHERE c.CategoryName = v.N);

INSERT INTO Locations (LocationName, Building, Floor)
SELECT v.N, v.B, v.F FROM (VALUES
(N'Phòng tự học', N'Tòa A', N'Tầng 2'),
(N'Phòng thực hành tin học', N'Tòa B', N'Tầng 3'),
(N'Hội trường lớn', N'Tòa A', N'Tầng 1'),
(N'Nhà đa năng', N'Nhà đa năng', N'Tầng 1'),
(N'Sân bóng rổ', NULL, NULL),
(N'Cổng chính', NULL, NULL),
(N'Cổng phụ', NULL, NULL),
(N'Trạm xe buýt', NULL, NULL),
(N'Phòng y tế', N'Tòa C', N'Tầng 1'),
(N'Phòng Đào tạo', N'Tòa A', N'Tầng 1'),
(N'Quán photo cổng chính', NULL, NULL)
) v(N, B, F) WHERE NOT EXISTS (SELECT 1 FROM Locations l WHERE l.LocationName = v.N);

INSERT INTO StorageLocations (StorageName, LocationDescription, Capacity, ResponsibleUserID)
SELECT v.N, v.D, v.C, v.U FROM (VALUES
(N'Kho Phòng Công tác sinh viên', N'Phòng 105 Tòa A', 40, @staffA),
(N'Kho Thư viện', N'Quầy thủ thư, tầng 1 Tòa A', 25, @staffA),
(N'Kho Nhà đa năng', N'Phòng dụng cụ, Nhà đa năng', 20, @staffB),
(N'Chốt bảo vệ cổng chính', N'Cạnh cổng chính', 15, @staffB)
) v(N, D, C, U) WHERE NOT EXISTS (SELECT 1 FROM StorageLocations s WHERE s.StorageName = v.N);

-- ---------- Ảnh minh họa ----------
CREATE TABLE #img (K VARCHAR(20) PRIMARY KEY, P VARCHAR(60));
INSERT INTO #img VALUES
('phone', '1511707171634-5f897ff02aa9'), ('laptop', '1496181133206-80ce9b88a853'), ('tablet', '1544244015-0df4b3ffc6b0'),
('earbuds', '1590658268037-6bf12165a8df'), ('headphone', '1505740420928-5e560c06d30e'), ('wallet', '1627123424574-724758594e93'),
('book', '1544947950-fa07a98d237f'), ('backpack', '1553062407-98eeb64c6a62'), ('shirt', '1521572163474-6864f9cf17ab'),
('watch', '1523275335684-37898b6baf30'), ('glasses', '1511499767150-a48a237f0083'), ('bottle', '1602143407151-7111542de6e8'),
('camera', '1516035069371-29a1b244cc32'), ('charger', '1583863788434-e58a36330cf0'), ('ring', '1605100804763-247f67b3557e'),
('jacket', '1551028719-00167b16eac5'), ('calc', '1587145820266-a5951ee6f620'), ('paper', '1450101499163-c8848c66ca85'),
('drink', '1556881286-fc6915169721'), ('laundry', '1610557892470-55d9e80c0bce'), ('food', '1512058564366-18510be2db19'),
('docs', '1568667256549-094345857637'), ('parcel', '1580674285054-bed31e145f59'), ('market', '1542838132-92c53300491e'),
('coffee', '1509042239860-f550ce710b93'), ('repair', '1597872200969-2b65d56bd16b'), ('desk', '1434030216411-0b793f4b4173');

-- ---------- Đồ nhặt được ----------
-- RETURNED: đã trả cho Owner, có đủ báo mất, yêu cầu nhận, xác minh và biên bản trao trả.
CREATE TABLE #it (
    Code CHAR(3) PRIMARY KEY, Cat NVARCHAR(100), Loc NVARCHAR(150), Name NVARCHAR(200), Descr NVARCHAR(500), Feat NVARCHAR(500),
    D INT, St VARCHAR(30), Sto NVARCHAR(100), Fr VARCHAR(30), Finder VARCHAR(20), Owner VARCHAR(20), LostNote NVARCHAR(500), Img VARCHAR(20),
    ItemID INT NULL, LostID INT NULL, ClaimID INT NULL, FoundAt DATETIME2 NULL
);
INSERT INTO #it (Code, Cat, Loc, Name, Descr, Feat, D, St, Sto, Fr, Finder, Owner, LostNote, Img) VALUES
('R01', N'Điện thoại', N'Căng tin', N'Điện thoại Samsung Galaxy A54', N'Nhặt được trên ghế gần quầy nước', N'Ốp trong, dán hình mèo sau lưng', 95, 'RETURNED', N'Kho Phòng Công tác sinh viên', 'CLOSED', 'SV004', 'SV005', N'Để quên trên ghế lúc ăn trưa', 'phone'),
('R02', N'Laptop', N'Phòng thực hành tin học', N'Laptop Dell Inspiron 15', N'Còn trên bàn sau giờ thực hành', N'Nắp máy có nhãn tên lớp CNTT1-K63', 92, 'RETURNED', N'Kho Phòng Công tác sinh viên', 'CLOSED', 'SV010', 'SV006', N'Vội sang lớp khác nên quên máy ở bàn số 12', 'laptop'),
('R03', N'Ví', N'Bãi gửi xe', N'Ví da đen', N'Rơi cạnh lối ra bãi xe', N'Bên trong có thẻ thư viện tên Linh', 88, 'RETURNED', N'Chốt bảo vệ cổng chính', 'CLOSED', 'SV008', 'SV007', N'Rơi khi lấy vé xe', 'wallet'),
('R04', N'Chìa khóa', N'Sân bóng', N'Chùm chìa khóa xe Honda', N'Nhặt ở hàng ghế khán đài', N'Móc khóa hình quả bóng, 2 chìa', 84, 'RETURNED', N'Kho Nhà đa năng', 'CLOSED', 'SV014', 'SV010', N'Rơi lúc đá bóng chiều', NULL),
('R05', N'Giấy tờ', N'Phòng Đào tạo', N'Thẻ sinh viên Vũ Thị Mai', N'Để quên trên quầy tiếp sinh viên', N'Thẻ lớp NNA1-K61', 80, 'RETURNED', N'Kho Phòng Công tác sinh viên', 'CLOSED', 'SV015', 'SV009', N'Quên khi nộp đơn xin xác nhận', NULL),
('R06', N'Ba lô', N'Thư viện', N'Ba lô xanh navy', N'Để lại ở tủ gửi đồ quá giờ', N'Ngăn trước có bình nước và sổ tay', 77, 'RETURNED', N'Kho Thư viện', 'CLOSED', 'SV011', 'SV012', N'Gửi ở tủ thư viện rồi quên lấy', 'backpack'),
('R07', N'Tai nghe', N'Phòng tự học', N'Tai nghe chụp tai màu đen', N'Nhặt trên bàn dãy cuối', N'Đệm tai bên trái hơi bong', 73, 'RETURNED', N'Kho Thư viện', 'CLOSED', 'SV005', 'SV016', N'Để trên bàn khi ra ngoài nghe điện thoại', 'headphone'),
('R08', N'Đồng hồ', N'Nhà đa năng', N'Đồng hồ thông minh dây trắng', N'Nhặt trong phòng thay đồ', N'Dây silicon trắng, mặt tròn', 69, 'RETURNED', N'Kho Nhà đa năng', 'CLOSED', 'SV013', 'SV014', N'Tháo ra lúc tập cầu lông', 'watch'),
('R09', N'Sách', N'Thư viện', N'Giáo trình Kinh tế vi mô', N'Kẹp giữa kệ sách tham khảo', N'Trang đầu ghi tên Huy, lớp KT2-K63', 65, 'RETURNED', N'Kho Thư viện', 'CLOSED', 'SV009', 'SV008', N'Để lẫn vào kệ sách của thư viện', 'book'),
('R10', N'Kính mắt', N'Hội trường lớn', N'Kính râm gọng vàng', N'Nhặt ở hàng ghế thứ 5 sau buổi lễ', N'Tròng xanh rêu, gọng kim loại mảnh', 61, 'RETURNED', N'Kho Phòng Công tác sinh viên', 'CLOSED', 'SV018', 'SV013', N'Bỏ quên sau lễ khai giảng', 'glasses'),
('R11', N'Bình nước', N'Sân bóng rổ', N'Bình giữ nhiệt xanh lá', N'Để lại dưới cột bóng rổ', N'Đáy bình có vết móp nhỏ', 57, 'RETURNED', N'Kho Nhà đa năng', 'CLOSED', 'SV016', 'SV018', N'Quên sau buổi tập bóng rổ', 'bottle'),
('R12', N'Máy tính cầm tay', N'Tòa B', N'Máy tính cầm tay màu trắng', N'Còn trong phòng B203 sau giờ thi', N'Mặt sau dán nhãn tên Trúc', 53, 'RETURNED', N'Kho Phòng Công tác sinh viên', 'CLOSED', 'SV020', 'SV019', N'Quên trong phòng thi B203', 'calc'),
('R13', N'Quần áo', N'Căng tin', N'Áo khoác da đen', N'Vắt trên lưng ghế, không ai nhận', N'Cỡ M, túi trong có khăn giấy', 48, 'RETURNED', N'Kho Văn phòng KTX', 'CLOSED', 'SV007', 'SV020', N'Cởi ra lúc ăn trưa rồi quên', 'jacket'),
('R14', N'Máy tính bảng', N'Thư viện', N'iPad màu xám kèm bút', N'Nhặt ở bàn đọc cạnh cửa sổ', N'Màn hình khóa là ảnh núi', 43, 'RETURNED', N'Kho Thư viện', 'CLOSED', 'SV012', 'SV011', N'Quên ở bàn đọc tầng 1', 'tablet'),
('R15', N'Phụ kiện', N'Phòng thực hành tin học', N'Sạc laptop màu trắng', N'Còn cắm ở ổ điện cuối phòng', N'Dây quấn băng dính xanh', 38, 'RETURNED', N'Kho Phòng Công tác sinh viên', 'CLOSED', 'SV006', 'SV004', N'Quên rút sạc sau giờ thực hành', 'charger'),
('R16', N'Trang sức', N'Phòng y tế', N'Nhẫn đính đá', N'Nhặt trên bồn rửa tay', N'Mặt trong khắc chữ N', 33, 'RETURNED', N'Kho Phòng Bảo vệ Tòa A', 'CLOSED', 'SV017', 'SV021', N'Tháo nhẫn để rửa tay rồi quên', 'ring'),
('R17', N'Mũ bảo hiểm', N'Bãi gửi xe', N'Mũ bảo hiểm nửa đầu màu đỏ', N'Rơi giữa hai hàng xe', N'Dán hình ngôi sao bên phải', 27, 'RETURNED', N'Chốt bảo vệ cổng chính', 'CLOSED', 'SV021', 'SV017', N'Treo ở xe, lúc ra không thấy', NULL),
('R18', N'Tai nghe', N'Trạm xe buýt', N'Tai nghe không dây hộp đen', N'Nhặt trên ghế chờ xe buýt', N'Hộp sạc có dây đeo', 20, 'RETURNED', N'Chốt bảo vệ cổng chính', 'CLOSED', 'SV019', 'SV015', N'Rơi khi chờ xe tuyến chiều', 'earbuds'),
('R19', N'Máy ảnh', N'Sân trường', N'Máy ảnh Sony kèm ống kính', N'Để quên trên ghế đá', N'Dây đeo màu xám, thẻ nhớ 64GB', 12, 'RETURNED', N'Kho Phòng Bảo vệ Tòa A', 'CLOSED', 'SV004', 'SV013', N'Chụp kỷ yếu xong để quên ở ghế đá', 'camera'),
('S01', N'Điện thoại', N'Thư viện', N'Điện thoại màu xanh không ốp', N'Nhặt dưới gầm bàn tự học', N'Góc trên bên trái có vết xước', 6, 'STORED', N'Kho Thư viện', 'RECEIVED', 'SV010', NULL, NULL, 'phone'),
('S02', N'Ví', N'Căng tin', N'Ví nâu gập đôi', N'Nhặt ở khu lấy khay cơm', N'Có vé gửi xe tháng và ảnh thẻ', 5, 'STORED', N'Kho Phòng Công tác sinh viên', 'RECEIVED', 'SV005', NULL, NULL, 'wallet'),
('S03', N'Ba lô', N'Ký túc xá', N'Ba lô vải tối màu', N'Để ở sảnh KTX từ tối hôm trước', N'Khóa kéo phụ bị hỏng', 9, 'STORED', N'Kho Văn phòng KTX', 'RECEIVED', 'SV014', NULL, NULL, 'backpack'),
('S04', N'Sách', N'Phòng tự học', N'Sách thơ tiếng Anh bìa đen', N'Để quên trên bàn', N'Có thẻ đánh dấu trang màu hồng', 14, 'STORED', N'Kho Thư viện', 'RECEIVED', 'SV018', NULL, NULL, 'book'),
('S05', N'Bình nước', N'Nhà đa năng', N'Bình nước nhám xanh lá', N'Còn lại sau buổi tập', N'Nắp có quai xách', 18, 'STORED', N'Kho Nhà đa năng', 'RECEIVED', 'SV016', NULL, NULL, 'bottle'),
('S06', N'Quần áo', N'Sân bóng', N'Áo phông trắng', N'Nhặt ở khán đài', N'Cỡ L, không in hình', 22, 'STORED', N'Kho Nhà đa năng', 'RECEIVED', 'SV008', NULL, NULL, 'shirt'),
('S07', N'Ô dù', N'Tòa A', N'Ô gấp màu xanh', N'Để ở giá ô tầng 1 nhiều ngày', N'Cán ô dán băng keo trắng', 30, 'STORED', N'Kho Phòng Bảo vệ Tòa A', 'RECEIVED', 'SV009', NULL, NULL, NULL),
('S08', N'Chìa khóa', N'Cổng phụ', N'Chìa khóa phòng trọ', N'Nhặt cạnh cổng phụ', N'Thẻ nhựa ghi số 302', 11, 'STORED', N'Chốt bảo vệ cổng chính', 'RECEIVED', 'SV020', NULL, NULL, NULL),
('S09', N'Đồng hồ', N'Phòng y tế', N'Đồng hồ dây trắng', N'Nhặt trên ghế chờ', N'Mặt kính không xước', 8, 'STORED', N'Kho Phòng Công tác sinh viên', 'RECEIVED', 'SV021', NULL, NULL, 'watch'),
('S10', N'Kính mắt', N'Cổng chính', N'Kính râm tròng xanh', N'Nhặt ở vỉa hè trước cổng', N'Gọng màu đồng', 4, 'STORED', N'Chốt bảo vệ cổng chính', 'RECEIVED', 'SV006', NULL, NULL, 'glasses'),
('C01', N'Phụ kiện', N'Thư viện', N'Củ sạc và dây cáp trắng', N'Còn cắm ở ổ điện tầng 1', N'Có nhãn giấy ghi chữ H', 7, 'RECEIVED', N'Kho Thư viện', 'RECEIVED', 'SV017', NULL, NULL, 'charger'),
('C02', N'Máy tính cầm tay', N'Tòa C', N'Máy tính cầm tay phím trắng', N'Nhặt trong phòng C105', N'Nắp đậy viết bút xóa', 3, 'RECEIVED', N'Kho Văn phòng KTX', 'RECEIVED', 'SV013', NULL, NULL, 'calc'),
('V01', N'Laptop', N'Phòng tự học', N'Laptop bạc 14 inch', N'Để lại ở bàn cạnh ổ điện', N'Có vết trầy ở cạnh phải', 5, 'VERIFYING', N'Kho Phòng Công tác sinh viên', 'RECEIVED', 'SV012', NULL, NULL, 'laptop'),
('V02', N'Máy tính bảng', N'Hội trường lớn', N'Máy tính bảng kèm bút cảm ứng', N'Nhặt dưới hàng ghế đầu', N'Bao da mất nút cài', 10, 'VERIFYING', N'Kho Phòng Công tác sinh viên', 'RECEIVED', 'SV019', NULL, NULL, 'tablet'),
('F01', N'Tai nghe', N'Tòa B', N'Tai nghe không dây màu trắng', N'Mình nhặt ở hành lang tầng 2, đang giữ giúp', N'Hộp có vết xước chữ V', 4, 'FOUND', NULL, 'APPROVED', 'SV007', NULL, NULL, 'earbuds'),
('F02', N'Ví', N'Bãi gửi xe', N'Ví nhỏ đựng thẻ', N'Mình nhặt gần máy quẹt thẻ', N'Có thẻ xe buýt tháng', 3, 'FOUND', NULL, 'APPROVED', 'SV015', NULL, NULL, 'wallet'),
('F03', N'Mũ bảo hiểm', N'Căng tin', N'Mũ bảo hiểm trắng có kính', N'Để ở chân cầu thang', N'Quai cài màu xám', 2, 'FOUND', NULL, 'APPROVED', 'SV011', NULL, NULL, NULL),
('F04', N'Sách', N'Quán photo cổng chính', N'Tập đề cương Triết học', N'Mình cầm nhầm khi lấy bản in', N'Ghi chú bằng bút đỏ ở chương 2', 6, 'FOUND', NULL, 'APPROVED', 'SV021', NULL, NULL, 'paper'),
('F05', N'Chìa khóa', N'Ký túc xá', N'Chìa khóa tủ cá nhân', N'Nhặt ở phòng giặt KTX', N'Buộc dây ruy băng xanh', 8, 'FOUND', NULL, 'APPROVED', 'SV016', NULL, NULL, NULL),
('F06', N'Trang sức', N'Nhà đa năng', N'Nhẫn bạc nhỏ', N'Nhặt trên sàn tập', N'Cỡ nhỏ, có đá trắng', 5, 'FOUND', NULL, 'APPROVED', 'SV010', NULL, NULL, 'ring'),
('P01', N'Ba lô', N'Trạm xe buýt', N'Ba lô học sinh màu xanh', N'Nhặt ở ghế chờ sáng nay', N'Bên trong có hộp bút', 1, 'FOUND', NULL, 'PENDING', 'SV018', NULL, NULL, 'backpack'),
('P02', N'Quần áo', N'Thư viện', N'Áo khoác treo ở ghế', N'Để qua đêm ở phòng đọc', N'Túi trái có vé xe', 1, 'FOUND', NULL, 'PENDING', 'SV009', NULL, NULL, 'jacket'),
('P03', N'Điện thoại', N'Sân bóng rổ', N'Điện thoại màn hình lớn', N'Mình đã mang tới chốt bảo vệ', N'Hết pin, ốp trong', 1, 'STORED', N'Chốt bảo vệ cổng chính', 'PENDING', 'SV014', NULL, NULL, 'phone'),
('X01', N'Khác', N'Sân trường', N'Đồ linh tinh', N'Nhặt được mấy thứ', NULL, 15, 'FOUND', NULL, 'REJECTED', 'SV020', NULL, NULL, NULL),
('H01', N'Bình nước', N'Phòng tự học', N'Cốc giữ nhiệt xanh', N'Mình đã trả tận tay chủ đồ', N'Có dán tên', 25, 'CLAIMED', NULL, 'CLOSED', 'SV005', NULL, NULL, 'bottle'),
('E01', N'Ô dù', N'Hội trường lớn', N'Ô dài màu đen', N'Quá thời hạn lưu kho không ai nhận', N'Cán gỗ', 110, 'EXPIRED', N'Kho Phòng Bảo vệ Tòa A', 'RECEIVED', 'SV004', NULL, NULL, NULL);

UPDATE #it SET FoundAt = DATEADD(MINUTE, -(D * 1440 + ABS(CHECKSUM(Code)) % 240), @now);

INSERT INTO Items (CategoryID, LocationID, ItemName, Description, IdentifyingFeatures, FoundDate, Status, StorageLocationID, TrackingCode, ReceivedAt, ReceivedBy, ReturnedAt, CreatedAt, UpdatedAt)
SELECT c.CategoryID, l.LocationID, t.Name, t.Descr, t.Feat, t.FoundAt, t.St, s.StorageLocationID, 'SEED-' + t.Code,
       CASE WHEN s.StorageLocationID IS NOT NULL AND t.Fr <> 'PENDING' THEN DATEADD(HOUR, 4, t.FoundAt) END,
       CASE WHEN s.StorageLocationID IS NOT NULL AND t.Fr <> 'PENDING' THEN s.ResponsibleUserID END,
       CASE WHEN t.St IN ('RETURNED', 'CLAIMED') THEN DATEADD(HOUR, 27, t.FoundAt) END,
       DATEADD(HOUR, 1, t.FoundAt),
       CASE WHEN t.St IN ('RETURNED', 'CLAIMED') THEN DATEADD(HOUR, 27, t.FoundAt) END
FROM #it t
JOIN Categories c ON c.CategoryName = t.Cat
JOIN Locations l ON l.LocationName = t.Loc
LEFT JOIN StorageLocations s ON s.StorageName = t.Sto
ORDER BY t.FoundAt;

UPDATE t SET ItemID = i.ItemID FROM #it t JOIN Items i ON i.TrackingCode = 'SEED-' + t.Code;
-- Mã tra cứu theo đúng kiểu backend sinh ra: TK-<năm>-<ItemID>
UPDATE i SET TrackingCode = 'TK-' + CAST(YEAR(i.CreatedAt) AS VARCHAR(4)) + '-' + RIGHT('00000' + CAST(i.ItemID AS VARCHAR(10)), 5)
FROM Items i JOIN #it t ON t.ItemID = i.ItemID;

INSERT INTO FoundReports (ItemID, FoundByUserID, ReportDescription, ReportedAt, Status, ApprovedBy, ApprovedAt)
SELECT t.ItemID, u.UserID, t.Descr, DATEADD(HOUR, 1, t.FoundAt), t.Fr,
       CASE WHEN t.Fr <> 'PENDING' THEN ISNULL(s.ResponsibleUserID, @staffA) END,
       CASE WHEN t.Fr <> 'PENDING' THEN DATEADD(HOUR, 4, t.FoundAt) END
FROM #it t
JOIN Users u ON u.StudentCode = t.Finder
LEFT JOIN StorageLocations s ON s.StorageName = t.Sto
ORDER BY t.ItemID;

INSERT INTO ItemImages (ItemID, ImageURL, IsPrimary, CreatedAt)
SELECT t.ItemID, 'https://images.unsplash.com/photo-' + g.P + '?auto=format&fit=crop&w=600&q=80', 1, DATEADD(HOUR, 1, t.FoundAt)
FROM #it t JOIN #img g ON g.K = t.Img
ORDER BY t.ItemID;

-- ---------- Báo mất ----------
-- Báo mất của các món đã trả
INSERT INTO LostReports (UserID, CategoryID, LocationID, Title, Description, LostDate, DistinguishingFeatures, RewardAmount, Status, ApprovedBy, ApprovedAt, CreatedAt, UpdatedAt)
SELECT u.UserID, c.CategoryID, l.LocationID, N'Mất ' + LOWER(LEFT(t.Name, 1)) + SUBSTRING(t.Name, 2, 200), t.LostNote, DATEADD(HOUR, -2, t.FoundAt), t.Feat,
       CASE WHEN t.Cat IN (N'Laptop', N'Máy ảnh', N'Máy tính bảng', N'Điện thoại') THEN 300000 ELSE 0 END,
       'FOUND', @staffA, DATEADD(HOUR, 5, t.FoundAt), DATEADD(HOUR, 3, t.FoundAt), DATEADD(HOUR, 27, t.FoundAt)
FROM #it t
JOIN Users u ON u.StudentCode = t.Owner
JOIN Categories c ON c.CategoryName = t.Cat
JOIN Locations l ON l.LocationName = t.Loc
ORDER BY t.FoundAt;

UPDATE t SET LostID = lr.LostReportID
FROM #it t JOIN Users u ON u.StudentCode = t.Owner
JOIN LostReports lr ON lr.UserID = u.UserID AND lr.LostDate = DATEADD(HOUR, -2, t.FoundAt);

-- Báo mất còn đang mở
CREATE TABLE #lost (Code VARCHAR(20), Cat NVARCHAR(100), Loc NVARCHAR(150), Title NVARCHAR(200), Descr NVARCHAR(500), Feat NVARCHAR(500), D INT, Reward INT, St VARCHAR(30), Img VARCHAR(20), LostID INT NULL);
INSERT INTO #lost (Code, Cat, Loc, Title, Descr, Feat, D, Reward, St, Img) VALUES
('SV016', N'Điện thoại', N'Thư viện', N'Mất điện thoại màu xanh ở thư viện', N'Học nhóm xong về tới phòng mới biết mất', N'Xước góc trên, không dùng ốp', 7, 300000, 'APPROVED', 'phone'),
('SV019', N'Ví', N'Căng tin', N'Rơi ví nâu gập đôi ở căng tin', N'Rơi lúc xếp hàng lấy cơm', N'Có vé gửi xe tháng và ảnh thẻ', 6, 100000, 'APPROVED', 'wallet'),
('SV006', N'Ba lô', N'Ký túc xá', N'Thất lạc ba lô ở sảnh ký túc xá', N'Để tạm ở sảnh rồi quên mang lên phòng', N'Ba lô vải, khóa phụ bị hỏng', 10, 0, 'APPROVED', 'backpack'),
('SV008', N'Đồng hồ', N'Tòa B', N'Mất đồng hồ dây trắng', N'Không nhớ rõ rơi ở Tòa B hay phòng y tế', N'Dây trắng, mặt tròn', 9, 50000, 'APPROVED', 'watch'),
('SV018', N'Laptop', N'Phòng tự học', N'Quên laptop bạc ở phòng tự học', N'Ra ngoài mua nước, quay lại không thấy', N'Trầy cạnh phải, máy 14 inch', 6, 500000, 'APPROVED', 'laptop'),
('SV013', N'Tai nghe', N'Tòa B', N'Rơi tai nghe không dây màu trắng', N'Rơi khi chuyển lớp ở tầng 2', N'Hộp có vết xước', 5, 0, 'APPROVED', 'earbuds'),
('SV012', N'Giấy tờ', N'Cổng phụ', N'Mất căn cước công dân', N'Rơi khi đi bộ về phòng trọ', N'Để trong bao nhựa trong', 2, 0, 'PENDING', NULL),
('SV021', N'Bình nước', N'Phòng thực hành tin học', N'Quên bình nước ở phòng máy', N'Để cạnh máy số 20', N'Bình xanh lá', 1, 0, 'PENDING', 'bottle'),
('SV010', N'Khác', N'Sân trường', N'Mất đồ', N'Ai nhặt được thì báo mình', NULL, 16, 0, 'REJECTED', NULL),
('SV005', N'Ô dù', N'Tòa C', N'Quên ô ở hành lang Tòa C', N'Mình đã mua ô mới nên đóng tin', N'Ô gấp màu tím', 28, 0, 'CLOSED', NULL);

INSERT INTO LostReports (UserID, CategoryID, LocationID, Title, Description, LostDate, DistinguishingFeatures, RewardAmount, Status, ApprovedBy, ApprovedAt, CreatedAt)
SELECT u.UserID, c.CategoryID, l.LocationID, t.Title, t.Descr, DATEADD(DAY, -t.D, @now), t.Feat, t.Reward, t.St,
       CASE WHEN t.St <> 'PENDING' THEN @staffA END,
       CASE WHEN t.St <> 'PENDING' THEN DATEADD(HOUR, 8, DATEADD(DAY, -t.D, @now)) END,
       DATEADD(HOUR, 4, DATEADD(DAY, -t.D, @now))
FROM #lost t
JOIN Users u ON u.StudentCode = t.Code
JOIN Categories c ON c.CategoryName = t.Cat
JOIN Locations l ON l.LocationName = t.Loc
ORDER BY t.D DESC;

UPDATE t SET LostID = lr.LostReportID FROM #lost t JOIN Users u ON u.StudentCode = t.Code JOIN LostReports lr ON lr.UserID = u.UserID AND lr.Title = t.Title;

INSERT INTO ItemImages (LostReportID, ImageURL, IsPrimary, CreatedAt)
SELECT t.LostID, 'https://images.unsplash.com/photo-' + g.P + '?auto=format&fit=crop&w=600&q=80', 1, DATEADD(HOUR, 4, DATEADD(DAY, -t.D, @now))
FROM #lost t JOIN #img g ON g.K = t.Img;

-- ---------- Gợi ý trùng khớp (cùng cách tính điểm với services/matching.ts) ----------
INSERT INTO MatchSuggestions (LostReportID, ItemID, MatchScore, Reason, Status, CreatedAt)
SELECT x.LostReportID, x.ItemID,
       50 + x.Same * 30 + CASE WHEN x.Gap <= 3 THEN 20 WHEN x.Gap <= 14 THEN 10 ELSE 0 END,
       N'Cùng danh mục (' + x.Cat + N')' + CASE WHEN x.Same = 1 THEN N', cùng khu vực (' + x.Loc + N')' ELSE N'' END
         + N', nhặt được sau ' + CAST(x.Gap AS NVARCHAR(10)) + N' ngày kể từ lúc mất',
       x.St, x.At
FROM (
    SELECT lr.LostReportID, t.ItemID, t.Cat, t.Loc, 1 AS Same, DATEDIFF(DAY, lr.LostDate, t.FoundAt) AS Gap, 'CONFIRMED' AS St, DATEADD(HOUR, 5, t.FoundAt) AS At
    FROM #it t JOIN LostReports lr ON lr.LostReportID = t.LostID
    UNION ALL
    SELECT o.LostID, t.ItemID, t.Cat, t.Loc, CASE WHEN o.Loc = t.Loc THEN 1 ELSE 0 END,
           CASE WHEN DATEDIFF(DAY, lr.LostDate, t.FoundAt) < 0 THEN 0 ELSE DATEDIFF(DAY, lr.LostDate, t.FoundAt) END, 'PENDING',
           CASE WHEN lr.ApprovedAt > DATEADD(HOUR, 4, t.FoundAt) THEN lr.ApprovedAt ELSE DATEADD(HOUR, 4, t.FoundAt) END
    FROM #lost o JOIN LostReports lr ON lr.LostReportID = o.LostID
    JOIN #it t ON t.Cat = o.Cat AND t.Finder <> o.Code
    WHERE o.St = 'APPROVED' AND t.St IN ('FOUND', 'RECEIVED', 'STORED', 'VERIFYING') AND t.Fr IN ('APPROVED', 'RECEIVED')
      AND t.FoundAt >= DATEADD(DAY, -1, lr.LostDate)
) x
ORDER BY x.At;

-- ---------- Yêu cầu nhận đồ ----------
INSERT INTO Claims (ItemID, UserID, ClaimReason, OwnershipEvidence, Status, SubmittedAt, ReviewedBy, ReviewedAt)
SELECT t.ItemID, u.UserID, t.LostNote, N'Đặc điểm của đồ: ' + t.Feat, 'APPROVED', DATEADD(HOUR, 20, t.FoundAt), s.ResponsibleUserID, DATEADD(HOUR, 27, t.FoundAt)
FROM #it t JOIN Users u ON u.StudentCode = t.Owner JOIN StorageLocations s ON s.StorageName = t.Sto
ORDER BY t.FoundAt;

UPDATE t SET ClaimID = c.ClaimID FROM #it t JOIN Claims c ON c.ItemID = t.ItemID;

INSERT INTO Returns (ItemID, ClaimID, ReturnedToUserID, HandledByUserID, ReturnDate, ReturnMethod, Notes)
SELECT c.ItemID, c.ClaimID, c.UserID, c.ReviewedBy, c.ReviewedAt, N'Nhận trực tiếp tại văn phòng/kho', N'Đã đối chiếu bằng chứng xác minh và bàn giao tài sản cho sinh viên'
FROM #it t JOIN Claims c ON c.ClaimID = t.ClaimID
ORDER BY c.ReviewedAt;

CREATE TABLE #cl (Item CHAR(3), Code VARCHAR(20), St VARCHAR(30), Reason NVARCHAR(500), Evi NVARCHAR(500), Rej NVARCHAR(500), H INT, Res VARCHAR(30), VNote NVARCHAR(500));
INSERT INTO #cl VALUES
('S01', 'SV016', 'PENDING', N'Điện thoại của mình để quên ở thư viện', N'Máy xước góc trên, có thể mở khóa trực tiếp', NULL, 30, NULL, NULL),
('S02', 'SV019', 'PENDING', N'Ví của mình rơi ở căng tin', N'Trong ví có vé gửi xe tháng và ảnh thẻ của mình', NULL, 28, NULL, NULL),
('S10', 'SV007', 'PENDING', N'Mình rơi kính trước cổng', N'Kính tròng xanh, có ảnh chụp lúc đeo', NULL, 20, NULL, NULL),
('V01', 'SV018', 'VERIFYING', N'Laptop mình quên ở phòng tự học', N'Có hóa đơn mua máy', NULL, 24, 'NEED_MORE_INFO', N'Chờ sinh viên mang hóa đơn bản gốc để đối chiếu số máy'),
('V02', 'SV011', 'VERIFYING', N'Máy tính bảng mình dùng khi dự hội thảo', N'Mở được bằng vân tay', NULL, 40, 'NEED_MORE_INFO', N'Máy hết pin, hẹn sạc đầy rồi mở khóa trực tiếp'),
('F02', 'SV017', 'PENDING', N'Ví đựng thẻ xe buýt của mình', N'Thẻ xe buýt ghi tên Yến', NULL, 10, NULL, NULL),
('F06', 'SV021', 'REJECTED', N'Nhẫn mình rơi lúc tập', N'Nhẫn bạc', N'Mô tả cỡ nhẫn không khớp với món đồ.', 26, 'NOT_MATCHED', N'Cỡ nhẫn người yêu cầu đưa ra lớn hơn thực tế'),
('S09', 'SV020', 'REJECTED', N'Đồng hồ của mình', N'Dây màu đen', N'Màu dây không đúng với món đồ trong kho.', 30, 'NOT_MATCHED', N'Người yêu cầu mô tả sai màu dây'),
('S04', 'SV005', 'CANCELLED', N'Sách mình để quên', N'Bìa đen', NULL, 48, NULL, NULL),
('F01', 'SV013', 'APPROVED', N'Tai nghe mình rơi ở tầng 2 Tòa B', N'Hộp có vết xước chữ V', NULL, 24, 'MATCHED', N'Mô tả đúng vết xước trên hộp, chờ hai bên bàn giao');

INSERT INTO Claims (ItemID, UserID, ClaimReason, OwnershipEvidence, Status, SubmittedAt, ReviewedBy, ReviewedAt, RejectionReason)
SELECT t.ItemID, u.UserID, x.Reason, x.Evi, x.St, DATEADD(HOUR, x.H, t.FoundAt),
       CASE WHEN x.St IN ('APPROVED', 'REJECTED') THEN @staffA END,
       CASE WHEN x.St IN ('APPROVED', 'REJECTED') THEN DATEADD(HOUR, x.H + 8, t.FoundAt) END, x.Rej
FROM #cl x JOIN #it t ON t.Code = x.Item JOIN Users u ON u.StudentCode = x.Code
ORDER BY DATEADD(HOUR, x.H, t.FoundAt);

INSERT INTO ClaimVerifications (ClaimID, VerifiedBy, VerificationMethod, VerificationNotes, Result, VerifiedAt)
SELECT c.ClaimID, c.ReviewedBy, N'Đối chiếu đặc điểm', N'Sinh viên mô tả đúng: ' + t.Feat, 'MATCHED', DATEADD(HOUR, -1, c.ReviewedAt)
FROM #it t JOIN Claims c ON c.ClaimID = t.ClaimID
UNION ALL
SELECT c.ClaimID, @staffA, N'Đối chiếu đặc điểm', x.VNote, x.Res, DATEADD(HOUR, 6, c.SubmittedAt)
FROM #cl x JOIN #it t ON t.Code = x.Item JOIN Users u ON u.StudentCode = x.Code JOIN Claims c ON c.ItemID = t.ItemID AND c.UserID = u.UserID
WHERE x.Res IS NOT NULL;

-- ---------- Rao vặt ----------
INSERT INTO ClassifiedCategories (CategoryName, Description)
SELECT v.N, v.D FROM (VALUES
(N'In ấn / Photo', N'In tài liệu, đóng quyển, scan...'),
(N'Sửa chữa / Cài đặt', N'Cài phần mềm, vệ sinh máy, sửa đồ điện nhỏ...'),
(N'Gia sư / Hỗ trợ học tập', N'Kèm môn học, hướng dẫn bài tập...'),
(N'Đưa đón / Đi chung xe', N'Đi chung xe về quê, đón ở bến xe...'),
(N'Chụp ảnh / Thiết kế', N'Chụp kỷ yếu, làm poster, slide...')
) v(N, D) WHERE NOT EXISTS (SELECT 1 FROM ClassifiedCategories c WHERE c.CategoryName = v.N);

CREATE TABLE #po (K CHAR(3) PRIMARY KEY, Code VARCHAR(20), Cat NVARCHAR(100), Loc NVARCHAR(150), Title NVARCHAR(200), Descr NVARCHAR(1000), Price INT, Ty VARCHAR(30), D INT, St VARCHAR(30), Asg VARCHAR(20), Img VARCHAR(20), Yr BIT, PostID INT NULL);
INSERT INTO #po (K, Code, Cat, Loc, Title, Descr, Price, Ty, D, St, Asg, Img, Yr) VALUES
('A01', 'SV004', N'Giao nhận đồ ăn / Nước uống', N'Phòng thực hành tin học', N'Nhờ mua 3 ly trà chanh lên phòng máy', N'Nhóm mình đang làm đồ án, nhờ bạn nào xuống cổng phụ mua giúp.', 15000, 'DELIVERY', 1, 'APPROVED', NULL, 'drink', 0),
('A02', 'SV007', N'Giao nhận đồ ăn / Nước uống', N'Ký túc xá', N'Nhờ mang cơm tối lên phòng 305 KTX', N'Mình bị đau chân nên không xuống căng tin được.', 20000, 'DELIVERY', 1, 'APPROVED', NULL, 'food', 0),
('A03', 'SV009', N'Chuyển phát tài liệu', N'Phòng Đào tạo', N'Nộp giúp đơn xin xác nhận sinh viên', N'Đơn đã ký sẵn, chỉ cần nộp ở quầy và chụp lại giấy hẹn.', 15000, 'HELP', 2, 'APPROVED', NULL, 'paper', 0),
('A04', 'SV011', N'Đi chợ / Mua đồ hộ', N'Cổng phụ', N'Đi chợ giúp 1 bữa cho phòng 4 người', N'Mình gửi danh sách và chuyển khoản trước tiền hàng.', 30000, 'HELP', 2, 'APPROVED', NULL, 'market', 1),
('A05', 'SV012', N'Sửa chữa / Cài đặt', N'Ký túc xá', N'Nhận vệ sinh laptop, tra keo tản nhiệt', N'Làm tại phòng KTX, khoảng 45 phút một máy.', 80000, 'SERVICES', 3, 'APPROVED', NULL, 'repair', 1),
('A06', 'SV008', N'Gia sư / Hỗ trợ học tập', N'Phòng tự học', N'Kèm môn Kinh tế vi mô trước kỳ thi', N'Học theo nhóm 2-3 bạn, mỗi buổi 90 phút.', 100000, 'SERVICES', 4, 'APPROVED', NULL, 'desk', 1),
('A07', 'SV013', N'Dịch vụ KTX', N'Ký túc xá', N'Nhận giặt sấy, lấy và trả đồ tận phòng', N'Tính theo kg, trả đồ trong ngày nếu gửi trước 9 giờ.', 20000, 'SERVICES', 5, 'APPROVED', NULL, 'laundry', 1),
('A08', 'SV018', N'In ấn / Photo', N'Quán photo cổng chính', N'Nhờ in và đóng quyển báo cáo 60 trang', N'Mình gửi file PDF, in hai mặt, bìa mềm.', 25000, 'HELP', 1, 'APPROVED', NULL, 'docs', 0),
('A09', 'SV015', N'Chuyển phát tài liệu', N'Cổng chính', N'Nhận hộ bưu phẩm ở cổng chính chiều nay', N'Gói nhỏ đã thanh toán, chỉ cần ký nhận.', 10000, 'DELIVERY', 1, 'APPROVED', NULL, 'parcel', 0),
('A10', 'SV021', N'Chụp ảnh / Thiết kế', N'Sân trường', N'Nhận chụp ảnh kỷ yếu theo nhóm nhỏ', N'Trả ảnh đã chỉnh màu trong 3 ngày.', 150000, 'SERVICES', 6, 'APPROVED', NULL, 'camera', 1),
('A11', 'SV010', N'Đưa đón / Đi chung xe', N'Trạm xe buýt', N'Tìm bạn đi chung xe về quê cuối tuần', N'Mình đi xe máy sáng thứ bảy, chia tiền xăng.', 50000, 'HELP', 2, 'APPROVED', NULL, NULL, 0),
('A12', 'SV006', N'Sửa chữa / Cài đặt', N'Phòng tự học', N'Nhờ cài SQL Server và Node.js cho máy mới', N'Máy Windows 11, cần cài để học môn cơ sở dữ liệu.', 50000, 'HELP', 3, 'APPROVED', NULL, 'laptop', 0),
('A13', 'SV019', N'Giao nhận đồ ăn / Nước uống', N'Thư viện', N'Nhờ mua cà phê mang tới thư viện', N'Hai ly ít đường, gặp ở cửa thư viện.', 10000, 'DELIVERY', 1, 'APPROVED', NULL, 'coffee', 0),
('A14', 'SV014', N'Dịch vụ KTX', N'Ký túc xá', N'Cần 2 bạn giúp chuyển phòng KTX', N'Khoảng 6 thùng đồ, từ tầng 1 lên tầng 3.', 60000, 'HELP', 2, 'APPROVED', NULL, 'parcel', 0),
('I01', 'SV005', N'Đi chợ / Mua đồ hộ', N'Cổng chính', N'Mua giúp giấy A4 và bút dạ', N'Một ram giấy A4 và 4 bút dạ xanh.', 15000, 'HELP', 3, 'IN_PROGRESS', 'SV020', 'desk', 0),
('I02', 'SV016', N'Giao nhận đồ ăn / Nước uống', N'Nhà đa năng', N'Ship 10 suất cơm cho đội bóng', N'Nhận ở căng tin lúc 11 giờ, giao tới Nhà đa năng.', 50000, 'DELIVERY', 2, 'IN_PROGRESS', 'SV004', 'food', 0),
('I03', 'SV017', N'Chụp ảnh / Thiết kế', N'Hội trường lớn', N'Nhờ làm poster cho câu lạc bộ tiếng Anh', N'Khổ A3, có sẵn nội dung và logo.', 70000, 'HELP', 5, 'IN_PROGRESS', 'SV021', 'desk', 0),
('I04', 'SV020', N'Gia sư / Hỗ trợ học tập', N'Phòng tự học', N'Tìm bạn kèm Toán rời rạc 3 buổi', N'Học buổi tối ở phòng tự học.', 200000, 'HELP', 6, 'IN_PROGRESS', 'SV006', 'book', 0),
('P01', 'SV018', N'Đi chợ / Mua đồ hộ', N'Cổng phụ', N'Nhờ mua thuốc cảm ở hiệu thuốc cổng phụ', N'Mình gửi ảnh đơn thuốc qua tin nhắn.', 15000, 'HELP', 0, 'PENDING', NULL, NULL, 0),
('P02', 'SV012', N'Sửa chữa / Cài đặt', N'Ký túc xá', N'Nhận sửa quạt và ổ cắm điện trong phòng', N'Có dụng cụ sẵn, báo giá trước khi làm.', 40000, 'SERVICES', 0, 'PENDING', NULL, 'repair', 0),
('P03', 'SV009', N'In ấn / Photo', N'Thư viện', N'Nhờ scan 20 trang tài liệu cũ', N'Tài liệu để ở quầy thư viện, cần file PDF.', 20000, 'HELP', 0, 'PENDING', NULL, 'docs', 0),
('D01', 'SV007', N'Chuyển phát tài liệu', N'Thư viện', N'Trả sách thư viện giúp mình', N'Ba quyển, hạn trả trong tuần.', 10000, 'DELIVERY', 20, 'SOLD', 'SV015', 'book', 0),
('D02', 'SV010', N'Dịch vụ KTX', N'Ký túc xá', N'Nhờ dọn phòng trước khi trả phòng', N'Phòng 4 người, làm khoảng 2 giờ.', 100000, 'HELP', 25, 'SOLD', 'SV014', 'laundry', 0),
('J01', 'SV011', N'Khác (Sự kiện, Điểm danh hộ)', N'Tòa A', N'Cần người thi hộ', N'Liên hệ riêng để trao đổi.', 500000, 'HELP', 12, 'REJECTED', NULL, NULL, 0),
('L01', 'SV013', N'Giao nhận đồ ăn / Nước uống', N'Căng tin', N'Nhận ship đồ ăn buổi trưa', N'Mình tạm nghỉ vì trùng lịch học.', 10000, 'SERVICES', 15, 'CLOSED', NULL, 'food', 0);

-- Tin không đặt hạn thì hiển thị tới khi người đăng đóng; một số tin đặt hạn 1 năm kể từ lúc chạy.
INSERT INTO ClassifiedPosts (UserID, ClassifiedCategoryID, LocationID, Title, Description, Price, PostType, ContactPhone, ContactZalo, PostExpiryDate, AssignedToUserID, AcceptedAt, Status, ApprovedBy, ApprovedAt, ViewCount, CreatedAt, UpdatedAt)
SELECT u.UserID, c.ClassifiedCategoryID, l.LocationID, p.Title, p.Descr, p.Price, p.Ty, u.Phone, u.Phone,
       CASE WHEN p.Yr = 1 THEN DATEADD(YEAR, 1, @now) END, a.UserID,
       CASE WHEN a.UserID IS NOT NULL THEN DATEADD(HOUR, 10, x.At) END, p.St,
       CASE WHEN p.St <> 'PENDING' THEN @staffA END, CASE WHEN p.St <> 'PENDING' THEN DATEADD(HOUR, 2, x.At) END,
       CASE WHEN p.St IN ('PENDING', 'REJECTED') THEN 0 ELSE 5 + ABS(CHECKSUM(p.Title)) % 60 END, x.At,
       CASE WHEN p.St <> 'PENDING' THEN DATEADD(HOUR, 10, x.At) END
FROM #po p
CROSS APPLY (SELECT DATEADD(MINUTE, -(p.D * 1440 + CASE WHEN p.D = 0 THEN 20 ELSE 0 END + ABS(CHECKSUM(p.K)) % 120), @now) AS At) x
JOIN Users u ON u.StudentCode = p.Code
JOIN ClassifiedCategories c ON c.CategoryName = p.Cat
JOIN Locations l ON l.LocationName = p.Loc
LEFT JOIN Users a ON a.StudentCode = p.Asg
ORDER BY x.At;

UPDATE p SET PostID = cp.PostID FROM #po p JOIN Users u ON u.StudentCode = p.Code JOIN ClassifiedPosts cp ON cp.UserID = u.UserID AND cp.Title = p.Title;

INSERT INTO ClassifiedImages (PostID, ImageURL, IsPrimary, CreatedAt)
SELECT p.PostID, 'https://images.unsplash.com/photo-' + g.P + '?auto=format&fit=crop&w=600&q=80', 1, cp.CreatedAt
FROM #po p JOIN #img g ON g.K = p.Img JOIN ClassifiedPosts cp ON cp.PostID = p.PostID
ORDER BY p.PostID;

CREATE TABLE #cm (Ord INT, K CHAR(3), Code VARCHAR(20), Txt NVARCHAR(1000));
INSERT INTO #cm VALUES
(1, 'A01', 'SV010', N'Trà chanh ít đá hay bình thường bạn?'), (2, 'A01', 'SV004', N'Bình thường nhé bạn.'),
(3, 'A02', 'SV014', N'Khoảng 6 giờ tối mình qua căng tin, có kịp không?'), (4, 'A02', 'SV007', N'Kịp bạn ơi, cảm ơn bạn.'),
(5, 'A03', 'SV005', N'Sáng mai mình lên phòng Đào tạo, mình nộp giúp được.'),
(6, 'A04', 'SV017', N'Danh sách khoảng bao nhiêu món vậy bạn?'), (7, 'A04', 'SV011', N'Tầm 8 món, toàn rau và thịt thôi.'),
(8, 'A05', 'SV006', N'Máy gaming có làm được không bạn?'), (9, 'A05', 'SV012', N'Được nhé, máy gaming lâu hơn khoảng 30 phút.'),
(10, 'A05', 'SV020', N'Mình đặt lịch chiều thứ tư nhé.'),
(11, 'A06', 'SV021', N'Nhóm mình có 3 bạn, học buổi tối được không?'), (12, 'A06', 'SV008', N'Được, tối thứ ba và thứ năm mình rảnh.'),
(13, 'A07', 'SV016', N'Chăn mỏng có nhận giặt không bạn?'), (14, 'A07', 'SV013', N'Có nhận, tính theo kg như quần áo.'),
(15, 'A08', 'SV019', N'Bạn cần lấy trước mấy giờ?'),
(16, 'A09', 'SV008', N'Chiều nay 4 giờ mình ở cổng chính, nhận giúp được.'),
(17, 'A10', 'SV009', N'Nhóm 6 người chụp nửa buổi thì giá sao bạn?'), (18, 'A10', 'SV021', N'Vẫn giá đó nhé, chụp khoảng 2 giờ.'),
(19, 'A12', 'SV018', N'Mình cài được, tối nay gặp ở phòng tự học nhé.'),
(20, 'A13', 'SV011', N'Mình đang ở quán, 10 phút nữa mang qua.'),
(21, 'A14', 'SV010', N'Mình với bạn cùng phòng giúp được sáng chủ nhật.'),
(22, 'I01', 'SV020', N'Mình nhận nhé, chiều mang qua.'),
(23, 'I02', 'SV004', N'Mình có xe, chở 10 suất được.'),
(24, 'I03', 'SV021', N'Mình gửi bản nháp trong hôm nay.');
INSERT INTO ClassifiedComments (PostID, UserID, CommentText, CreatedAt)
SELECT p.PostID, u.UserID, m.Txt, DATEADD(MINUTE, 150 + m.Ord * 10, cp.CreatedAt)
FROM #cm m JOIN #po p ON p.K = m.K JOIN ClassifiedPosts cp ON cp.PostID = p.PostID JOIN Users u ON u.StudentCode = m.Code
ORDER BY m.Ord;

-- ---------- Báo cáo vi phạm ----------
CREATE TABLE #rp (Ord INT, K CHAR(3), Code VARCHAR(20), Reason NVARCHAR(500), St VARCHAR(30), Res NVARCHAR(500));
INSERT INTO #rp VALUES
(1, 'A05', 'SV019', N'Giá ghi trong bài khác với giá báo qua tin nhắn', 'RESOLVED', N'Đã nhắc người đăng thống nhất giá trong bài.'),
(2, 'A06', 'SV016', N'Nghi ngờ nhận làm bài tập hộ', 'REJECTED', N'Nội dung bài là kèm học, không có vi phạm.'),
(3, 'A07', 'SV005', N'Trả đồ trễ so với cam kết', 'RESOLVED', N'Hai bên đã thỏa thuận lại thời gian trả đồ.'),
(4, 'A10', 'SV017', N'Ảnh minh họa không phải ảnh do người đăng chụp', 'RESOLVED', N'Đã yêu cầu ghi rõ ảnh chỉ mang tính minh họa.'),
(5, 'A11', 'SV013', N'Chưa ghi rõ giờ xuất phát', 'REJECTED', N'Đây là góp ý, không phải vi phạm.'),
(6, 'A12', 'SV021', N'Sợ bài yêu cầu cài phần mềm không bản quyền', 'RESOLVED', N'Phần mềm trong bài đều có bản miễn phí, đã giải thích cho người báo.'),
(7, 'A14', 'SV005', N'Tiền công quá thấp so với khối lượng việc', 'REJECTED', N'Giá do hai bên tự thỏa thuận.'),
(8, 'D01', 'SV018', N'Bài đã xong nhưng vẫn có người nhắn hỏi', 'RESOLVED', N'Bài đã chuyển sang trạng thái hoàn tất.'),
(9, 'D02', 'SV020', N'Người đăng chậm thanh toán', 'RESOLVED', N'Người đăng đã thanh toán đủ.'),
(10, 'J01', 'SV008', N'Bài tìm người thi hộ, vi phạm quy chế', 'RESOLVED', N'Bài đã bị từ chối và nhắc nhở người đăng.'),
(11, 'J01', 'SV014', N'Nội dung gian lận thi cử', 'RESOLVED', N'Bài đã bị từ chối và nhắc nhở người đăng.'),
(12, 'L01', 'SV009', N'Nhận đơn rồi hủy phút cuối', 'RESOLVED', N'Người đăng đã xin lỗi và đóng bài.'),
(13, 'A04', 'SV015', N'Yêu cầu ứng tiền hàng trước', 'PROCESSING', NULL),
(14, 'A07', 'SV018', N'Mất một chiếc tất khi giặt', 'PROCESSING', NULL),
(15, 'I03', 'SV012', N'Dùng logo câu lạc bộ khi chưa được phép', 'PROCESSING', NULL),
(16, 'A01', 'SV021', N'Bài trùng với bài đã đăng trước đó', 'PENDING', NULL),
(17, 'A09', 'SV020', N'Không ghi rõ loại hàng trong bưu phẩm', 'PENDING', NULL),
(18, 'A11', 'SV019', N'Số điện thoại liên hệ không gọi được', 'PENDING', NULL),
(19, 'A13', 'SV006', N'Đăng sai danh mục', 'PENDING', NULL),
(20, 'I02', 'SV011', N'Thông tin giờ giao không khớp trong bình luận', 'PENDING', NULL);
INSERT INTO Reports (ReportedByUserID, TargetUserID, PostID, Reason, Status, HandledBy, HandledAt, Resolution, CreatedAt)
SELECT r.UserID, cp.UserID, cp.PostID, x.Reason, x.St,
       CASE WHEN x.St <> 'PENDING' THEN @staffB END, CASE WHEN x.St <> 'PENDING' THEN DATEADD(HOUR, 18, cp.CreatedAt) END, x.Res, DATEADD(MINUTE, 660 + x.Ord, cp.CreatedAt)
FROM #rp x JOIN #po p ON p.K = x.K JOIN ClassifiedPosts cp ON cp.PostID = p.PostID JOIN Users r ON r.StudentCode = x.Code
ORDER BY x.Ord;

-- ---------- Tin nhắn ----------
CREATE TABLE #ms (Ord INT, F VARCHAR(20), T VARCHAR(20), Txt NVARCHAR(1000), M INT, R BIT);
INSERT INTO #ms VALUES
(1, 'SV013', 'SV007', N'Chào bạn, mình là chủ chiếc tai nghe bạn nhặt được.', 2000, 1), (2, 'SV007', 'SV013', N'Chào bạn, mình đang giữ đây.', 1990, 1),
(3, 'SV013', 'SV007', N'Chiều nay 5 giờ mình qua Tòa B nhận được không?', 1980, 1), (4, 'SV007', 'SV013', N'Được nhé, mình chờ ở sảnh tầng 1.', 1975, 0),
(5, 'SV020', 'SV005', N'Mình nhận đơn mua giấy A4 rồi nhé.', 1700, 1), (6, 'SV005', 'SV020', N'Cảm ơn bạn, mình chuyển khoản trước tiền giấy.', 1690, 1),
(7, 'SV020', 'SV005', N'Ok bạn, chiều mình mang qua.', 1680, 0),
(8, 'SV004', 'SV016', N'Mười suất cơm lấy lúc 11 giờ đúng không?', 1500, 1), (9, 'SV016', 'SV004', N'Đúng rồi, bạn nhận ở quầy số 2 nhé.', 1490, 1),
(10, 'SV004', 'SV016', N'Mình có mang thùng giữ nhiệt.', 1480, 1), (11, 'SV016', 'SV004', N'Tuyệt, cảm ơn bạn nhiều.', 1470, 0),
(12, 'SV021', 'SV017', N'Bạn thích poster tông xanh hay tông cam?', 1200, 1), (13, 'SV017', 'SV021', N'Tông xanh nhé, giống màu logo.', 1190, 1),
(14, 'SV021', 'SV017', N'Mình gửi bản nháp tối nay.', 1180, 0),
(15, 'SV006', 'SV020', N'Buổi đầu mình học phần đồ thị trước nhé?', 900, 1), (16, 'SV020', 'SV006', N'Được bạn, mình đang vướng phần đó.', 890, 1),
(17, 'SV006', 'SV020', N'Vậy 7 giờ tối ở phòng tự học.', 880, 1),
(18, 'SV006', 'SV012', N'Bạn còn lịch vệ sinh laptop thứ bảy không?', 600, 1), (19, 'SV012', 'SV006', N'Còn 2 giờ chiều nhé bạn.', 590, 1),
(20, 'SV006', 'SV012', N'Mình đặt giờ đó.', 585, 0),
(21, 'SV017', 'SV015', N'Ví đựng thẻ bạn nhặt hình như của mình.', 400, 1), (22, 'SV015', 'SV017', N'Bạn gửi yêu cầu nhận đồ trên web giúp mình nhé.', 390, 1),
(23, 'SV017', 'SV015', N'Mình gửi rồi, đang chờ duyệt.', 380, 0),
(24, 'SV009', 'SV021', N'Nhóm mình chốt chụp kỷ yếu sáng chủ nhật nhé.', 200, 0);
INSERT INTO Messages (SenderID, ReceiverID, Content, IsRead, CreatedAt)
SELECT s.UserID, r.UserID, m.Txt, m.R, DATEADD(MINUTE, -m.M, @now)
FROM #ms m JOIN Users s ON s.StudentCode = m.F JOIN Users r ON r.StudentCode = m.T
ORDER BY m.Ord;

-- ---------- Thông báo ----------
INSERT INTO Notifications (UserID, Title, Message, NotificationType, RelatedID, IsRead, CreatedAt)
SELECT x.UserID, x.Title, x.Msg, x.Ty, x.Rel, x.R, x.At FROM (
    SELECT c.UserID, N'Yêu cầu nhận đồ đã được duyệt' AS Title, N'Yêu cầu nhận "' + t.Name + N'" đã được duyệt. Nơi nhận: ' + t.Sto + N'.' AS Msg, 'CLAIM_APPROVED' AS Ty, c.ClaimID AS Rel, 1 AS R, c.ReviewedAt AS At
    FROM #it t JOIN Claims c ON c.ClaimID = t.ClaimID
    UNION ALL
    SELECT lr.UserID, N'Tìm thấy món đồ có thể là của bạn', N'Có ' + CAST(COUNT(*) AS NVARCHAR(5)) + N' món đồ khớp với bài "' + lr.Title + N'". Xem trong mục Gợi Ý Trùng Khớp.', 'MATCH_FOUND', lr.LostReportID, 0, MAX(ms.CreatedAt)
    FROM #lost o JOIN LostReports lr ON lr.LostReportID = o.LostID JOIN MatchSuggestions ms ON ms.LostReportID = lr.LostReportID
    GROUP BY lr.UserID, lr.Title, lr.LostReportID
    UNION ALL
    SELECT cp.UserID, N'Có người nhận việc của bạn', a.FullName + N' (SĐT ' + a.Phone + N') đã nhận đơn "' + cp.Title + N'". Hãy liên hệ để trao đổi.', 'CLASSIFIED_ASSIGNED', cp.PostID, 0, cp.AcceptedAt
    FROM #po p JOIN ClassifiedPosts cp ON cp.PostID = p.PostID JOIN Users a ON a.UserID = cp.AssignedToUserID WHERE p.St = 'IN_PROGRESS'
    UNION ALL
    SELECT c.UserID, N'Yêu cầu nhận đồ bị từ chối', N'Yêu cầu nhận "' + t.Name + N'" bị từ chối. Lý do: ' + c.RejectionReason, 'CLAIM_REJECTED', c.ClaimID, 0, c.ReviewedAt
    FROM #it t JOIN Claims c ON c.ItemID = t.ItemID WHERE c.Status = 'REJECTED'
) x ORDER BY x.At;

-- ---------- Nhật ký hệ thống ----------
INSERT INTO AuditLogs (UserID, Action, EntityName, EntityID, NewValue, CreatedAt)
SELECT x.UserID, x.Act, x.Ent, x.Rel, x.Txt, x.At FROM (
    SELECT c.ReviewedBy AS UserID, 'UPDATE_CLAIM_STATUS' AS Act, 'Claims' AS Ent, c.ClaimID AS Rel, N'Xử lý yêu cầu nhận đồ -> APPROVED' AS Txt, c.ReviewedAt AS At
    FROM #it t JOIN Claims c ON c.ClaimID = t.ClaimID
    UNION ALL
    SELECT c.UserID, 'CREATE_CLAIM', 'Claims', c.ClaimID, N'Yêu cầu nhận đồ: ' + t.Name, c.SubmittedAt
    FROM #it t JOIN Claims c ON c.ItemID = t.ItemID WHERE c.Status IN ('PENDING', 'VERIFYING')
    UNION ALL
    SELECT cp.AssignedToUserID, 'ASSIGN_CLASSIFIED_POST', 'ClassifiedPosts', cp.PostID, N'Sinh viên nhận việc/giao dịch cho bài #' + CAST(cp.PostID AS NVARCHAR(10)), cp.AcceptedAt
    FROM #po p JOIN ClassifiedPosts cp ON cp.PostID = p.PostID WHERE cp.AssignedToUserID IS NOT NULL
) x ORDER BY x.At;

-- Số lượng trong kho tính lại theo đồ thực sự đang lưu (cùng cách đếm với services/storage.ts)
UPDATE s SET CurrentQuantity = (
    SELECT COUNT(*) FROM Items i WHERE i.StorageLocationID = s.StorageLocationID AND i.Status IN ('RECEIVED', 'STORED', 'VERIFYING')
      AND NOT EXISTS (SELECT 1 FROM FoundReports fr WHERE fr.ItemID = i.ItemID AND fr.Status IN ('PENDING', 'REJECTED')))
FROM StorageLocations s;

COMMIT TRANSACTION;

DROP TABLE #img, #it, #lost, #cl, #po, #cm, #rp, #ms;
PRINT N'Đã thêm dữ liệu mẫu bổ sung.';
GO
