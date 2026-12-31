import crypto from 'crypto';
import { Request, Response } from 'express';
import { sql, config, addAuditLog, withTransaction } from '../config/db';
import { uploadImages, removeUploadedFiles, removeStoredImages } from '../middleware/uploadImages';
import { optionalAuth, requireAuth, requireStaff, isStaffRole } from '../middleware/optionalAuth';
import { generateMatchSuggestions } from '../services/matching';
import { notifyUser } from '../services/notifications';
import { assertStorageHasRoom } from '../services/storage';
import { HttpError, assertActive, createRouter, readId, readPastDate, readRequiredId, readText, sendError } from '../utils/http';

const router = createRouter();

// Các bước nhân viên được tự chuyển. Nhập kho, bàn giao và trao trả có thao tác riêng.
const IN_STORAGE_STATUSES = ['RECEIVED', 'STORED', 'VERIFYING'];
const ITEM_TRANSITIONS: Record<string, string[]> = {
  STORED: IN_STORAGE_STATUSES,
  VERIFYING: IN_STORAGE_STATUSES,
  EXPIRED: ['FOUND', ...IN_STORAGE_STATUSES],
  DISPOSED: [...IN_STORAGE_STATUSES, 'EXPIRED']
};

// Có yêu cầu đã duyệt nhưng chủ đồ chưa xác nhận nhận được đồ.
const AWAITING_HANDOVER = `EXISTS (SELECT 1 FROM Claims c WHERE c.ItemID = i.ItemID AND c.Status = 'APPROVED' AND NOT EXISTS (SELECT 1 FROM Returns r WHERE r.ClaimID = c.ClaimID))`;

const ITEM_SELECT = `
  SELECT i.ItemID, i.CategoryID, c.CategoryName, i.LocationID, l.LocationName,
         i.ItemName, i.Description, i.IdentifyingFeatures, i.FoundDate, i.Status,
         i.StorageLocationID, s.StorageName, i.TrackingCode, i.ReceivedBy, i.ReturnedAt,
         i.CreatedAt, image.ImageURL,
         fr.FoundReportID, fr.FoundByUserID, u.FullName AS FinderName, u.Phone AS FinderPhone, u.Email AS FinderEmail,
         fr.Status AS FoundReportStatus, fr.ReportDescription,
         CAST(CASE WHEN ${AWAITING_HANDOVER} THEN 1 ELSE 0 END AS BIT) AS AwaitingHandover
  FROM Items i
  LEFT JOIN Categories c ON i.CategoryID = c.CategoryID
  LEFT JOIN Locations l ON i.LocationID = l.LocationID
  LEFT JOIN StorageLocations s ON i.StorageLocationID = s.StorageLocationID
  LEFT JOIN FoundReports fr ON fr.ItemID = i.ItemID
  LEFT JOIN Users u ON fr.FoundByUserID = u.UserID
  OUTER APPLY (SELECT TOP 1 ImageURL FROM ItemImages WHERE ItemID = i.ItemID ORDER BY IsPrimary DESC, ImageID) image
`;

async function loadItem(itemId: number) {
  const pool = await sql.connect(config);
  const result = await pool.request().input('ItemID', sql.Int, itemId).query(`${ITEM_SELECT} WHERE i.ItemID = @ItemID`);
  return result.recordset[0];
}

// GET /items: lấy danh sách vật phẩm đã nhặt / lưu kho (hỗ trợ tìm kiếm/lọc)
router.get('/items', optionalAuth, async (req: Request, res: Response) => {
  const { search, categoryId, locationId, status } = req.query;

  try {
    const pool = await sql.connect(config);
    let query = `${ITEM_SELECT} WHERE 1 = 1`;
    const request = pool.request();

    // Tin báo nhặt chưa duyệt hoặc bị từ chối chỉ hiển thị với chính người đăng hoặc Admin/Staff
    if (!isStaffRole(req.authUser?.roleId)) {
      // Tin CLOSED mà đồ vẫn FOUND nghĩa là người nhặt đã ẩn tin.
      query += ` AND (fr.FoundReportID IS NULL OR fr.Status IN ('APPROVED', 'RECEIVED') OR (fr.Status = 'CLOSED' AND i.Status <> 'FOUND')`;
      if (req.authUser) {
        query += ` OR fr.FoundByUserID = @viewerUserId`;
        request.input('viewerUserId', sql.Int, req.authUser.userId);
      }
      query += `)`;
    }

    if (search) {
      query += ` AND (LOWER(i.ItemName) LIKE '%' + LOWER(@search) + '%' OR LOWER(i.Description) LIKE '%' + LOWER(@search) + '%' ${isStaffRole(req.authUser?.roleId) ? `OR LOWER(i.IdentifyingFeatures) LIKE '%' + LOWER(@search) + '%'` : ''} OR LOWER(i.TrackingCode) LIKE '%' + LOWER(@search) + '%')`;
      request.input('search', sql.NVarChar(200), search.toString().slice(0, 200));
    }
    if (categoryId) {
      query += ` AND i.CategoryID = @categoryId`;
      request.input('categoryId', sql.Int, readId(categoryId, 'Danh mục'));
    }
    if (locationId) {
      query += ` AND i.LocationID = @locationId`;
      request.input('locationId', sql.Int, readId(locationId, 'Địa điểm'));
    }
    if (status) {
      query += ` AND i.Status = @status`;
      request.input('status', sql.VarChar(30), status.toString());
    }

    query += ' ORDER BY i.CreatedAt DESC';
    const result = await request.query(query);
    // Đặc điểm nhận dạng dùng để đối chiếu khi có người nhận đồ, nên chỉ nhân viên và người nhặt được xem.
    if (!isStaffRole(req.authUser?.roleId)) {
      for (const item of result.recordset) {
        if (req.authUser && item.FoundByUserID === req.authUser.userId) continue;
        item.HasHiddenFeatures = !!item.IdentifyingFeatures;
        item.IdentifyingFeatures = null;
        item.FinderEmail = null;
        if (!req.authUser) item.FinderPhone = null;
      }
    }
    return res.json(result.recordset);
  } catch (error) {
    return sendError(res, error, 'Không thể tải vật phẩm.');
  }
});

// GET /found-reports: danh sách tất cả các tin báo nhặt (Admin/Staff)
router.get('/found-reports', requireStaff, async (_req: Request, res: Response) => {
  try {
    const pool = await sql.connect(config);
    const result = await pool.request().query(`
      SELECT fr.FoundReportID, fr.ItemID, fr.FoundByUserID, u.FullName AS FinderName, u.Phone AS FinderPhone, u.Email AS FinderEmail,
             fr.ReportDescription, fr.ReportedAt, fr.Status AS FoundReportStatus, fr.ApprovedBy, fr.ApprovedAt,
             i.ItemName, i.TrackingCode, i.Status AS ItemStatus, i.FoundDate,
             i.CategoryID, c.CategoryName, i.LocationID, l.LocationName,
             i.StorageLocationID, s.StorageName, i.Description, i.IdentifyingFeatures,
             image.ImageURL
      FROM FoundReports fr
      INNER JOIN Items i ON fr.ItemID = i.ItemID
      LEFT JOIN Users u ON fr.FoundByUserID = u.UserID
      LEFT JOIN Categories c ON i.CategoryID = c.CategoryID
      LEFT JOIN Locations l ON i.LocationID = l.LocationID
      LEFT JOIN StorageLocations s ON i.StorageLocationID = s.StorageLocationID
      OUTER APPLY (SELECT TOP 1 ImageURL FROM ItemImages WHERE ItemID = i.ItemID ORDER BY IsPrimary DESC, ImageID) image
      ORDER BY fr.ReportedAt DESC
    `);
    return res.json(result.recordset);
  } catch (error) {
    return sendError(res, error, 'Không thể tải báo nhặt đồ.');
  }
});

// PUT /found-reports/:id/status: duyệt hoặc từ chối tin báo nhặt đồ (Admin/Staff)
router.put('/found-reports/:id/status', requireStaff, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const { Status } = req.body;
  const staffId = req.authUser!.userId;

  if (!['APPROVED', 'REJECTED'].includes(Status)) {
    return res.status(400).json({ message: 'Trạng thái chỉ được là APPROVED hoặc REJECTED.' });
  }

  try {
    const report = await withTransaction(async (newRequest) => {
      const current = (await newRequest().input('FoundReportID', sql.Int, id).query(`
        SELECT fr.ItemID, fr.FoundByUserID, fr.Status, i.ItemName, i.Status AS ItemStatus, i.StorageLocationID
        FROM FoundReports fr WITH (UPDLOCK)
        INNER JOIN Items i WITH (UPDLOCK) ON i.ItemID = fr.ItemID
        WHERE fr.FoundReportID = @FoundReportID
      `)).recordset[0];
      if (!current) throw new HttpError(404, 'Không tìm thấy tin báo nhặt.');
      if (current.Status !== 'PENDING') throw new HttpError(409, 'Tin báo nhặt này đã được xử lý trước đó.');

      // Người nhặt chọn nộp kho: duyệt tin nghĩa là nhân viên xác nhận kho đã nhận được đồ.
      const receivesIntoStorage = Status === 'APPROVED' && current.ItemStatus === 'STORED' && current.StorageLocationID;
      if (receivesIntoStorage) await assertStorageHasRoom(newRequest, current.StorageLocationID);

      await newRequest()
        .input('Status', sql.VarChar(30), receivesIntoStorage ? 'RECEIVED' : Status)
        .input('StaffID', sql.Int, staffId)
        .input('FoundReportID', sql.Int, id)
        .query('UPDATE FoundReports SET Status = @Status, ApprovedBy = @StaffID, ApprovedAt = GETDATE() WHERE FoundReportID = @FoundReportID');
      if (receivesIntoStorage) {
        await newRequest()
          .input('ItemID', sql.Int, current.ItemID)
          .input('StaffID', sql.Int, staffId)
          .query('UPDATE Items SET ReceivedBy = @StaffID, ReceivedAt = GETDATE(), UpdatedAt = GETDATE() WHERE ItemID = @ItemID');
      }
      return current;
    });

    await notifyUser({
      userId: report.FoundByUserID,
      title: Status === 'APPROVED' ? 'Tin báo nhặt đã được duyệt' : 'Tin báo nhặt bị từ chối',
      message: Status === 'APPROVED'
        ? `Tin "${report.ItemName}" đã được duyệt và đang hiển thị công khai. Cảm ơn bạn!`
        : `Tin "${report.ItemName}" không được duyệt. Bạn có thể đăng lại với thông tin đầy đủ hơn.`,
      type: `FOUND_REPORT_${Status}`,
      relatedId: report.ItemID
    });
    if (Status === 'APPROVED') {
      await generateMatchSuggestions({ itemId: report.ItemID });
    }

    await addAuditLog('APPROVE_FOUND_REPORT', 'FoundReports', id, staffId, `Phê duyệt tin báo nhặt #${id} -> ${Status}`);
    return res.json({ message: 'Đã cập nhật trạng thái tin báo nhặt.' });
  } catch (error) {
    return sendError(res, error, 'Không thể cập nhật trạng thái tin báo nhặt.');
  }
});

// POST /found-reports: tạo báo nhặt đồ
// Hỗ trợ 2 chế độ cất giữ:
// 1. Người tìm thấy tự giữ: CustodyType = 'FINDER' -> Status = 'FOUND', StorageLocationID = null
// 2. Bàn giao lưu kho: CustodyType = 'WAREHOUSE' -> Status = 'STORED', StorageLocationID = ...
router.post('/found-reports', requireAuth, uploadImages.array('images', 10), async (req: Request, res: Response) => {
  const { CustodyType, Status: inputStatus } = req.body;
  const files = req.files as Express.Multer.File[] | undefined;
  const finderUserId = req.authUser!.userId;
  const isStaff = isStaffRole(req.authUser!.roleId);
  const isStored = CustodyType === 'WAREHOUSE' || inputStatus === 'STORED';

  const categoryId = readRequiredId(req.body.CategoryID, 'Danh mục');
  const locationId = readId(req.body.LocationID, 'Địa điểm');
  const itemName = readText(req.body.ItemName, 'Tên vật phẩm', 200, true);
  const description = readText(req.body.Description, 'Mô tả', 5000);
  const features = readText(req.body.IdentifyingFeatures, 'Đặc điểm nhận dạng', 2000);
  const foundDate = readPastDate(req.body.FoundDate, 'Ngày nhặt được');
  const storageLocationId = isStored ? readRequiredId(req.body.StorageLocationID, 'Kho đã bàn giao đồ vật') : null;

  const itemStatus = isStored ? 'STORED' : 'FOUND';
  // Chỉ ghi nhận người tiếp nhận khi chính nhân viên tạo tin; sinh viên gửi kho thì để trống.
  const receivedBy = isStored && isStaff ? finderUserId : null;
  const foundReportStatus = !isStaff ? 'PENDING' : isStored ? 'RECEIVED' : 'APPROVED';

  try {
    const { itemId, trackingCode } = await withTransaction(async (newRequest) => {
      await assertActive(newRequest, 'Categories', categoryId);
      await assertActive(newRequest, 'Locations', locationId);
      if (storageLocationId) await assertStorageHasRoom(newRequest, storageLocationId);

      // Chèn mã tạm rồi đổi thành mã theo ItemID để không bao giờ trùng.
      const insertItem = await newRequest()
        .input('CategoryID', sql.Int, categoryId)
        .input('LocationID', sql.Int, locationId)
        .input('ItemName', sql.NVarChar(200), itemName)
        .input('Description', sql.NVarChar(sql.MAX), description)
        .input('IdentifyingFeatures', sql.NVarChar(sql.MAX), features)
        .input('FoundDate', sql.DateTime2, foundDate)
        .input('Status', sql.VarChar(30), itemStatus)
        .input('StorageLocationID', sql.Int, storageLocationId)
        .input('TrackingCode', sql.VarChar(50), `TMP-${crypto.randomUUID()}`)
        .input('ReceivedBy', sql.Int, receivedBy)
        .query(`
          INSERT INTO Items (CategoryID, LocationID, ItemName, Description, IdentifyingFeatures, FoundDate, Status, StorageLocationID, TrackingCode, ReceivedBy, ReceivedAt, CreatedAt)
          OUTPUT INSERTED.ItemID
          VALUES (@CategoryID, @LocationID, @ItemName, @Description, @IdentifyingFeatures, @FoundDate, @Status, @StorageLocationID, @TrackingCode, @ReceivedBy,
                  CASE WHEN @ReceivedBy IS NOT NULL THEN GETDATE() ELSE NULL END, GETDATE())
        `);
      const newItemId: number = insertItem.recordset[0].ItemID;
      const code = `TK-${new Date().getFullYear()}-${String(newItemId).padStart(5, '0')}`;

      await newRequest()
        .input('ItemID', sql.Int, newItemId)
        .input('TrackingCode', sql.VarChar(50), code)
        .query('UPDATE Items SET TrackingCode = @TrackingCode WHERE ItemID = @ItemID');

      await newRequest()
        .input('ItemID', sql.Int, newItemId)
        .input('FoundByUserID', sql.Int, finderUserId)
        .input('ReportDescription', sql.NVarChar(sql.MAX), description)
        .input('Status', sql.VarChar(30), foundReportStatus)
        .input('ApprovedBy', sql.Int, isStaff ? finderUserId : null)
        .query(`
          INSERT INTO FoundReports (ItemID, FoundByUserID, ReportDescription, ReportedAt, Status, ApprovedBy, ApprovedAt)
          VALUES (@ItemID, @FoundByUserID, @ReportDescription, GETDATE(), @Status, @ApprovedBy, CASE WHEN @ApprovedBy IS NOT NULL THEN GETDATE() ELSE NULL END)
        `);

      for (const [index, image] of (files || []).entries()) {
        await newRequest()
          .input('ItemID', sql.Int, newItemId)
          .input('ImageURL', sql.VarChar(500), `/uploads/${image.filename}`)
          .input('IsPrimary', sql.Bit, index === 0)
          .query('INSERT INTO ItemImages (ItemID, ImageURL, IsPrimary) VALUES (@ItemID, @ImageURL, @IsPrimary)');
      }

      return { itemId: newItemId, trackingCode: code };
    });

    // Tin của sinh viên phải được duyệt rồi mới đem đi so khớp.
    if (isStaff) {
      await generateMatchSuggestions({ itemId });
    }

    await addAuditLog('CREATE_FOUND_ITEM', 'Items', itemId, finderUserId, `Báo nhặt đồ: ${itemName} [${trackingCode}], Hiện trạng: ${itemStatus}`);
    return res.status(201).json(await loadItem(itemId));
  } catch (error) {
    removeUploadedFiles(files);
    return sendError(res, error, 'Không thể tạo báo nhặt đồ.');
  }
});

// PUT /items/:id/store: Tiếp nhận bàn giao vật phẩm vào kho (chuyển từ FOUND sang STORED)
router.put('/items/:id/store', requireStaff, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const storageLocationId = readRequiredId(req.body.StorageLocationID, 'Kho lưu trữ');
  const staffId = req.authUser!.userId;

  try {
    const stored = await withTransaction(async (newRequest) => {
      await assertStorageHasRoom(newRequest, storageLocationId);
      const update = await newRequest()
        .input('ItemID', sql.Int, id)
        .input('StorageLocationID', sql.Int, storageLocationId)
        .input('ReceivedBy', sql.Int, staffId)
        .query(`
          UPDATE Items
          SET Status = 'STORED', StorageLocationID = @StorageLocationID,
              ReceivedAt = GETDATE(), ReceivedBy = @ReceivedBy, UpdatedAt = GETDATE()
          WHERE ItemID = @ItemID AND Status IN ('FOUND', 'RECEIVED')
            AND NOT EXISTS (SELECT 1 FROM FoundReports WHERE ItemID = @ItemID AND Status = 'REJECTED')
        `);
      if (update.rowsAffected[0] === 0) {
        throw new HttpError(409, 'Vật phẩm không tồn tại, tin đã bị từ chối, hoặc không còn chờ nhập kho.');
      }

      // Nhân viên đã cầm đồ trên tay nên tin báo nhặt coi như được xác minh.
      await newRequest()
        .input('ItemID', sql.Int, id)
        .input('StaffID', sql.Int, staffId)
        .query(`
          UPDATE FoundReports
          SET Status = 'RECEIVED',
              ApprovedBy = ISNULL(ApprovedBy, @StaffID),
              ApprovedAt = ISNULL(ApprovedAt, GETDATE())
          WHERE ItemID = @ItemID AND Status IN ('PENDING', 'APPROVED', 'CLOSED')
        `);

      return (await newRequest().input('ItemID', sql.Int, id).query(`
        SELECT i.ItemName, s.StorageName, fr.FoundByUserID, waiting.ClaimID, waiting.UserID AS OwnerID
        FROM Items i
        INNER JOIN StorageLocations s ON s.StorageLocationID = i.StorageLocationID
        LEFT JOIN FoundReports fr ON fr.ItemID = i.ItemID
        OUTER APPLY (
          SELECT TOP 1 c.ClaimID, c.UserID FROM Claims c
          WHERE c.ItemID = i.ItemID AND c.Status = 'APPROVED' AND NOT EXISTS (SELECT 1 FROM Returns r WHERE r.ClaimID = c.ClaimID)
        ) waiting
        WHERE i.ItemID = @ItemID
      `)).recordset[0];
    });

    // Người nhặt nộp kho thay vì giao tận tay: chủ đồ đã được duyệt cần biết nơi nhận mới.
    if (stored.OwnerID) {
      await notifyUser({
        userId: stored.OwnerID,
        title: 'Nơi nhận đồ đã thay đổi',
        message: `Người nhặt đã nộp "${stored.ItemName}" vào ${stored.StorageName}. Bạn hãy đến đó để nhận.`,
        type: 'CLAIM_APPROVED',
        relatedId: stored.ClaimID
      });
    }

    if (stored.FoundByUserID && stored.FoundByUserID !== staffId) {
      await notifyUser({
        userId: stored.FoundByUserID,
        title: 'Kho đã nhận đồ bạn nộp',
        message: `"${stored.ItemName}" đã được tiếp nhận vào ${stored.StorageName}. Cảm ơn bạn!`,
        type: 'ITEM_STORED',
        relatedId: id
      });
    }

    await generateMatchSuggestions({ itemId: id });
    await addAuditLog('STORE_FOUND_ITEM', 'Items', id, staffId, `Tiếp nhận đồ vào kho #${storageLocationId}`);
    return res.json({ message: 'Đã tiếp nhận bàn giao đồ vào kho thành công.' });
  } catch (error) {
    return sendError(res, error, 'Lỗi khi nhập kho vật phẩm.');
  }
});

// PUT /items/:id/handover: người nhặt (đang tự giữ đồ) xác nhận đã trả đồ cho chủ, tin được ẩn khỏi danh sách.
// Dùng trạng thái CLAIMED; RETURNED chỉ dành cho đồ có biên bản trao trả do nhân viên duyệt.
router.put('/items/:id/handover', requireAuth, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const userId = req.authUser!.userId;

  try {
    const updated = await withTransaction(async (newRequest) => {
      const update = await newRequest()
        .input('ItemID', sql.Int, id)
        .input('UserID', sql.Int, userId)
        .query(`
          UPDATE i
          SET i.Status = 'CLAIMED', i.ReturnedAt = GETDATE(), i.UpdatedAt = GETDATE()
          FROM Items i
          INNER JOIN FoundReports fr ON fr.ItemID = i.ItemID
          WHERE i.ItemID = @ItemID AND i.Status = 'FOUND'
            AND fr.FoundByUserID = @UserID AND fr.Status = 'APPROVED'
            AND NOT ${AWAITING_HANDOVER}
        `);
      if (update.rowsAffected[0] === 0) return null;

      const cancelled = await newRequest()
        .input('ItemID', sql.Int, id)
        .query(`
          UPDATE FoundReports SET Status = 'CLOSED' WHERE ItemID = @ItemID;
          UPDATE Claims
          SET Status = 'CANCELLED', RejectionReason = N'Người nhặt đã trả đồ trực tiếp cho chủ.'
          OUTPUT INSERTED.ClaimID, INSERTED.UserID
          WHERE ItemID = @ItemID AND Status IN ('PENDING', 'VERIFYING');
          UPDATE MatchSuggestions SET Status = 'REJECTED' WHERE ItemID = @ItemID AND Status = 'PENDING';
        `);
      return cancelled.recordset;
    });
    if (!updated) {
      return res.status(409).json({ message: 'Chỉ người nhặt đang tự giữ đồ mới được xác nhận, tin phải đã được duyệt và không đang chờ chủ đồ xác nhận.' });
    }

    await addAuditLog('HANDOVER_ITEM', 'Items', id, userId, `Người nhặt xác nhận đã trả đồ #${id} cho chủ, ẩn tin`);
    const item = await loadItem(id);
    for (const claim of updated) {
      await notifyUser({
        userId: claim.UserID,
        title: 'Yêu cầu nhận đồ đã đóng',
        message: `Người nhặt đã trả "${item.ItemName}" trực tiếp cho chủ nên yêu cầu của bạn được đóng lại. Nếu bạn chưa nhận được đồ, hãy liên hệ nhân viên.`,
        type: 'CLAIM_CANCELLED',
        relatedId: claim.ClaimID
      });
    }
    return res.json(item);
  } catch (error) {
    return sendError(res, error, 'Không thể xác nhận đã trả đồ.');
  }
});

// Khóa món đồ và kiểm tra người nhặt có được ẩn / xóa tin không.
async function lockOwnFoundItem(newRequest: () => sql.Request, itemId: number, userId: number) {
  const item = (await newRequest().input('ItemID', sql.Int, itemId).query(`
    SELECT i.ItemName, i.Status, fr.FoundReportID, fr.FoundByUserID, fr.Status AS FoundReportStatus,
           (SELECT COUNT(*) FROM Claims c WHERE c.ItemID = i.ItemID AND c.Status IN ('PENDING', 'VERIFYING')) + CASE WHEN ${AWAITING_HANDOVER} THEN 1 ELSE 0 END AS OpenClaims,
           (SELECT COUNT(*) FROM Claims c WHERE c.ItemID = i.ItemID) AS AllClaims,
           (SELECT COUNT(*) FROM Reports r WHERE (r.ItemID = i.ItemID OR r.FoundReportID = fr.FoundReportID) AND r.Status IN ('PENDING', 'PROCESSING')) AS OpenReports
    FROM Items i WITH (UPDLOCK, HOLDLOCK)
    INNER JOIN FoundReports fr WITH (UPDLOCK) ON fr.ItemID = i.ItemID
    WHERE i.ItemID = @ItemID
  `)).recordset[0];
  if (!item) throw new HttpError(404, 'Không tìm thấy vật phẩm.');
  if (item.FoundByUserID !== userId) throw new HttpError(403, 'Chỉ người đăng tin mới được ẩn hoặc xóa tin.');
  // Tin bị từ chối thì kho chưa từng nhận đồ, nên không tính là đồ trong kho.
  if (item.Status !== 'FOUND' && item.FoundReportStatus !== 'REJECTED') {
    throw new HttpError(409, 'Đồ đã nộp vào kho hoặc đã trao trả nên không thể ẩn hoặc xóa tin.');
  }
  if (item.OpenClaims > 0) {
    throw new HttpError(409, 'Đang có người xin nhận món đồ này nên chưa thể ẩn hoặc xóa tin. Hãy chờ nhân viên xử lý.');
  }
  return item;
}

// PUT /items/:id/visibility: người nhặt ẩn tin (báo nhặt CLOSED, đồ vẫn FOUND) hoặc hiện lại (chờ duyệt lại)
router.put('/items/:id/visibility', requireAuth, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const userId = req.authUser!.userId;
  const { Hidden } = req.body;
  if (typeof Hidden !== 'boolean') return res.status(400).json({ message: 'Thiếu lựa chọn ẩn hoặc hiện lại tin.' });

  try {
    await withTransaction(async (newRequest) => {
      const item = await lockOwnFoundItem(newRequest, id, userId);
      if (Hidden && !['PENDING', 'APPROVED'].includes(item.FoundReportStatus)) throw new HttpError(409, 'Chỉ tin đang hiển thị hoặc chờ duyệt mới ẩn được.');
      if (!Hidden && item.FoundReportStatus !== 'CLOSED') throw new HttpError(409, 'Chỉ tin đang ẩn mới hiện lại được.');
      // Xóa gợi ý còn chờ để khi hiện lại hệ thống so khớp lại từ đầu.
      await newRequest()
        .input('ItemID', sql.Int, id)
        .input('Status', sql.VarChar(30), Hidden ? 'CLOSED' : 'PENDING')
        .query(`
          UPDATE FoundReports SET Status = @Status WHERE ItemID = @ItemID;
          DELETE FROM MatchSuggestions WHERE ItemID = @ItemID AND Status = 'PENDING';
        `);
    });
    await addAuditLog(Hidden ? 'HIDE_FOUND_REPORT' : 'RELIST_FOUND_REPORT', 'Items', id, userId, `Người đăng ${Hidden ? 'ẩn' : 'hiện lại'} tin nhặt đồ #${id}`);
    return res.json(await loadItem(id));
  } catch (error) {
    return sendError(res, error, 'Không thể ẩn hoặc hiện lại tin nhặt đồ.');
  }
});

// DELETE /items/:id: người nhặt xóa hẳn tin của mình khi còn tự giữ đồ
router.delete('/items/:id', requireAuth, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const userId = req.authUser!.userId;

  try {
    const { name, images } = await withTransaction(async (newRequest) => {
      const item = await lockOwnFoundItem(newRequest, id, userId);
      if (item.OpenReports > 0) throw new HttpError(409, 'Tin đang có báo cáo vi phạm chờ xử lý nên chưa thể xóa. Bạn có thể ẩn tin.');
      if (item.AllClaims > 0) throw new HttpError(409, 'Tin đã từng có người xin nhận nên được giữ lại làm lịch sử. Bạn có thể ẩn tin.');

      const stored = await newRequest().input('ItemID', sql.Int, id).query('SELECT ImageURL FROM ItemImages WHERE ItemID = @ItemID');
      await newRequest()
        .input('ItemID', sql.Int, id)
        .input('FoundReportID', sql.Int, item.FoundReportID)
        .query(`
          UPDATE Reports SET ItemID = NULL, FoundReportID = NULL WHERE ItemID = @ItemID OR FoundReportID = @FoundReportID;
          DELETE FROM MatchSuggestions WHERE ItemID = @ItemID;
          DELETE FROM ItemImages WHERE ItemID = @ItemID;
          DELETE FROM FoundReports WHERE ItemID = @ItemID;
          DELETE FROM Items WHERE ItemID = @ItemID;
        `);
      return { name: item.ItemName as string, images: stored.recordset.map((row) => row.ImageURL as string) };
    });

    removeStoredImages(images);
    await addAuditLog('DELETE_FOUND_REPORT', 'Items', id, userId, `Người đăng xóa tin nhặt đồ #${id}: ${name}`);
    return res.json({ message: 'Đã xóa tin nhặt đồ.' });
  } catch (error) {
    return sendError(res, error, 'Không thể xóa tin nhặt đồ.');
  }
});

// PUT /items/:id: cập nhật trạng thái hoặc kho lưu trữ của vật phẩm (Admin/Staff)
router.put('/items/:id', requireStaff, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const Status = req.body.Status as string | undefined;
  const storageLocationId = readId(req.body.StorageLocationID, 'Kho');

  if (Status === 'RETURNED') {
    return res.status(400).json({ message: 'Hãy trao trả đồ thông qua việc duyệt yêu cầu nhận đồ để có biên bản trao trả.' });
  }
  if (Status && !ITEM_TRANSITIONS[Status]) {
    return res.status(400).json({ message: `Không thể chuyển sang trạng thái '${Status}'.` });
  }
  if (!Status && !storageLocationId) {
    return res.status(400).json({ message: 'Không có thông tin nào để cập nhật.' });
  }

  try {
    await withTransaction(async (newRequest) => {
      const item = (await newRequest().input('ItemID', sql.Int, id).query(`
        SELECT i.Status, i.StorageLocationID, fr.Status AS FoundReportStatus,
               (SELECT COUNT(*) FROM Claims c WHERE c.ItemID = i.ItemID AND c.Status IN ('PENDING', 'VERIFYING')) + CASE WHEN ${AWAITING_HANDOVER} THEN 1 ELSE 0 END AS OpenClaims
        FROM Items i WITH (UPDLOCK)
        LEFT JOIN FoundReports fr ON fr.ItemID = i.ItemID
        WHERE i.ItemID = @ItemID
      `)).recordset[0];
      if (!item) throw new HttpError(404, 'Không tìm thấy vật phẩm.');
      if (['PENDING', 'REJECTED'].includes(item.FoundReportStatus)) {
        throw new HttpError(409, 'Tin báo nhặt của món đồ này chưa được duyệt.');
      }
      if (Status && !ITEM_TRANSITIONS[Status].includes(item.Status)) {
        throw new HttpError(409, `Không thể chuyển món đồ từ trạng thái '${item.Status}' sang '${Status}'.`);
      }
      if (['EXPIRED', 'DISPOSED'].includes(Status || '') && item.OpenClaims > 0) {
        throw new HttpError(409, 'Món đồ đang có yêu cầu nhận chờ xử lý. Hãy xử lý yêu cầu trước.');
      }
      if (storageLocationId && !IN_STORAGE_STATUSES.includes(item.Status)) {
        throw new HttpError(409, 'Chỉ đồ đang lưu kho mới chuyển kho được.');
      }
      if (Status === 'STORED' && !storageLocationId && !item.StorageLocationID) {
        throw new HttpError(400, 'Vui lòng chọn kho lưu trữ.');
      }
      if (storageLocationId && storageLocationId !== item.StorageLocationID) {
        await assertStorageHasRoom(newRequest, storageLocationId);
      }

      await newRequest()
        .input('ItemID', sql.Int, id)
        .input('Status', sql.VarChar(30), Status || null)
        .input('StorageLocationID', sql.Int, storageLocationId)
        .query(`
          UPDATE Items
          SET Status = ISNULL(@Status, Status),
              StorageLocationID = ISNULL(@StorageLocationID, StorageLocationID),
              UpdatedAt = GETDATE()
          WHERE ItemID = @ItemID;

          IF @Status IN ('EXPIRED', 'DISPOSED')
            UPDATE MatchSuggestions SET Status = 'REJECTED' WHERE ItemID = @ItemID AND Status = 'PENDING';
        `);
    });

    await addAuditLog('UPDATE_ITEM', 'Items', id, req.authUser!.userId, `Cập nhật đồ vật #${id} -> ${Status ?? 'giữ nguyên trạng thái'}${storageLocationId ? `, kho #${storageLocationId}` : ''}`);
    return res.json(await loadItem(id));
  } catch (error) {
    return sendError(res, error, 'Không thể cập nhật trạng thái vật phẩm.');
  }
});

export default router;
