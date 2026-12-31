import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import { sql, config, addAuditLog, withTransaction } from '../config/db';
import { uploadImages, removeUploadedFiles } from '../middleware/uploadImages';
import { optionalAuth, requireAuth, requireStaff, isStaffRole } from '../middleware/optionalAuth';
import { generateMatchSuggestions } from '../services/matching';

const router = Router();

const ITEM_STATUSES = ['FOUND', 'RECEIVED', 'STORED', 'VERIFYING', 'CLAIMED', 'RETURNED', 'EXPIRED', 'DISPOSED'];

const ITEM_SELECT = `
  SELECT i.ItemID, i.CategoryID, c.CategoryName, i.LocationID, l.LocationName,
         i.ItemName, i.Description, i.IdentifyingFeatures, i.FoundDate, i.Status,
         i.StorageLocationID, s.StorageName, i.TrackingCode, i.ReceivedBy, i.ReturnedAt,
         i.CreatedAt, image.ImageURL,
         fr.FoundReportID, fr.FoundByUserID, u.FullName AS FinderName, u.Phone AS FinderPhone, u.Email AS FinderEmail,
         fr.Status AS FoundReportStatus, fr.ReportDescription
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
      query += ` AND (fr.FoundReportID IS NULL OR fr.Status IN ('APPROVED', 'RECEIVED', 'CLOSED')`;
      if (req.authUser) {
        query += ` OR fr.FoundByUserID = @viewerUserId`;
        request.input('viewerUserId', sql.Int, req.authUser.userId);
      }
      query += `)`;
    }

    if (search) {
      query += ` AND (LOWER(i.ItemName) LIKE '%' + LOWER(@search) + '%' OR LOWER(i.Description) LIKE '%' + LOWER(@search) + '%' OR LOWER(i.IdentifyingFeatures) LIKE '%' + LOWER(@search) + '%' OR LOWER(i.TrackingCode) LIKE '%' + LOWER(@search) + '%')`;
      request.input('search', sql.NVarChar(200), search.toString());
    }
    if (categoryId) {
      query += ` AND i.CategoryID = @categoryId`;
      request.input('categoryId', sql.Int, Number(categoryId));
    }
    if (locationId) {
      query += ` AND i.LocationID = @locationId`;
      request.input('locationId', sql.Int, Number(locationId));
    }
    if (status) {
      query += ` AND i.Status = @status`;
      request.input('status', sql.VarChar(30), status.toString());
    }

    query += ' ORDER BY i.CreatedAt DESC';
    const result = await request.query(query);
    return res.json(result.recordset);
  } catch (error) {
    return res.status(500).json({ message: 'Không thể tải vật phẩm.', error: (error as Error).message });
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
    return res.status(500).json({ message: 'Không thể tải báo nhặt đồ.', error: (error as Error).message });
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
    const pool = await sql.connect(config);
    const update = await pool.request()
      .input('Status', sql.VarChar(30), Status)
      .input('ApprovedBy', sql.Int, staffId)
      .input('FoundReportID', sql.Int, id)
      .query(`
        UPDATE FoundReports
        SET Status = @Status, ApprovedBy = @ApprovedBy, ApprovedAt = GETDATE()
        OUTPUT INSERTED.ItemID
        WHERE FoundReportID = @FoundReportID AND Status = 'PENDING'
      `);

    if (update.recordset.length === 0) {
      return res.status(409).json({ message: 'Tin báo nhặt không tồn tại hoặc đã được xử lý trước đó.' });
    }

    if (Status === 'APPROVED') {
      await generateMatchSuggestions({ itemId: update.recordset[0].ItemID });
    }

    await addAuditLog('APPROVE_FOUND_REPORT', 'FoundReports', id, staffId, `Phê duyệt tin báo nhặt #${id} -> ${Status}`);
    return res.json({ message: 'Đã cập nhật trạng thái tin báo nhặt.' });
  } catch (error) {
    return res.status(500).json({ message: 'Không thể cập nhật trạng thái tin báo nhặt.', error: (error as Error).message });
  }
});

// POST /found-reports: tạo báo nhặt đồ
// Hỗ trợ 2 chế độ cất giữ:
// 1. Người tìm thấy tự giữ: CustodyType = 'FINDER' -> Status = 'FOUND', StorageLocationID = null
// 2. Bàn giao lưu kho: CustodyType = 'WAREHOUSE' -> Status = 'STORED', StorageLocationID = ...
router.post('/found-reports', requireAuth, uploadImages.array('images', 10), async (req: Request, res: Response) => {
  const { CategoryID, LocationID, ItemName, Description, IdentifyingFeatures, FoundDate, StorageLocationID, CustodyType, Status: inputStatus } = req.body;
  const files = req.files as Express.Multer.File[] | undefined;
  const finderUserId = req.authUser!.userId;
  const isStaff = isStaffRole(req.authUser!.roleId);

  if (!CategoryID || !ItemName?.trim()) {
    removeUploadedFiles(files);
    return res.status(400).json({ message: 'Thiếu danh mục hoặc tên vật phẩm.' });
  }

  const isStored = CustodyType === 'WAREHOUSE' || inputStatus === 'STORED';
  if (isStored && !StorageLocationID) {
    removeUploadedFiles(files);
    return res.status(400).json({ message: 'Vui lòng chọn kho đã bàn giao đồ vật.' });
  }
  if (FoundDate && new Date(FoundDate).getTime() > Date.now() + 60 * 1000) {
    removeUploadedFiles(files);
    return res.status(400).json({ message: 'Ngày nhặt được không thể ở tương lai.' });
  }

  const itemStatus = isStored ? 'STORED' : 'FOUND';
  // Chỉ ghi nhận người tiếp nhận khi chính nhân viên tạo tin; sinh viên gửi kho thì để trống.
  const receivedBy = isStored && isStaff ? finderUserId : null;
  const foundReportStatus = isStaff ? 'APPROVED' : 'PENDING';

  try {
    const { itemId, trackingCode } = await withTransaction(async (newRequest) => {
      // Chèn mã tạm rồi đổi thành mã theo ItemID để không bao giờ trùng.
      const insertItem = await newRequest()
        .input('CategoryID', sql.Int, Number(CategoryID))
        .input('LocationID', sql.Int, LocationID ? Number(LocationID) : null)
        .input('ItemName', sql.NVarChar(200), ItemName.trim())
        .input('Description', sql.NVarChar(sql.MAX), Description || '')
        .input('IdentifyingFeatures', sql.NVarChar(sql.MAX), IdentifyingFeatures || '')
        .input('FoundDate', sql.DateTime2, FoundDate ? new Date(FoundDate) : new Date())
        .input('Status', sql.VarChar(30), itemStatus)
        .input('StorageLocationID', sql.Int, isStored ? Number(StorageLocationID) : null)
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
        .input('ReportDescription', sql.NVarChar(sql.MAX), Description || '')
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
    if (foundReportStatus === 'APPROVED') {
      await generateMatchSuggestions({ itemId });
    }

    await addAuditLog('CREATE_FOUND_ITEM', 'Items', itemId, finderUserId, `Báo nhặt đồ: ${ItemName} [${trackingCode}], Hiện trạng: ${itemStatus}`);
    return res.status(201).json(await loadItem(itemId));
  } catch (error) {
    removeUploadedFiles(files);
    return res.status(500).json({ message: 'Không thể tạo báo nhặt đồ.', error: (error as Error).message });
  }
});

// PUT /items/:id/store: Tiếp nhận bàn giao vật phẩm vào kho (chuyển từ FOUND sang STORED)
router.put('/items/:id/store', requireStaff, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const { StorageLocationID } = req.body;
  const staffId = req.authUser!.userId;

  if (!StorageLocationID) {
    return res.status(400).json({ message: 'Cần chọn kho lưu trữ.' });
  }

  try {
    await withTransaction(async (newRequest) => {
      const update = await newRequest()
        .input('ItemID', sql.Int, id)
        .input('StorageLocationID', sql.Int, Number(StorageLocationID))
        .input('ReceivedBy', sql.Int, staffId)
        .query(`
          UPDATE Items
          SET Status = 'STORED', StorageLocationID = @StorageLocationID,
              ReceivedAt = GETDATE(), ReceivedBy = @ReceivedBy, UpdatedAt = GETDATE()
          WHERE ItemID = @ItemID AND Status IN ('FOUND', 'RECEIVED')
        `);
      if (update.rowsAffected[0] === 0) {
        throw Object.assign(new Error('Vật phẩm không tồn tại hoặc không còn ở trạng thái chờ nhập kho.'), { status: 409 });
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
          WHERE ItemID = @ItemID AND Status IN ('PENDING', 'APPROVED')
        `);
    });

    await generateMatchSuggestions({ itemId: id });
    await addAuditLog('STORE_FOUND_ITEM', 'Items', id, staffId, `Tiếp nhận đồ vào kho #${StorageLocationID}`);
    return res.json({ message: 'Đã tiếp nhận bàn giao đồ vào kho thành công.' });
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status) return res.status(status).json({ message: (error as Error).message });
    return res.status(500).json({ message: 'Lỗi khi nhập kho vật phẩm.', error: (error as Error).message });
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
        `);
      if (update.rowsAffected[0] === 0) return false;

      await newRequest()
        .input('ItemID', sql.Int, id)
        .query(`
          UPDATE FoundReports SET Status = 'CLOSED' WHERE ItemID = @ItemID;
          UPDATE Claims
          SET Status = 'CANCELLED', RejectionReason = N'Người nhặt đã trả đồ trực tiếp cho chủ.'
          WHERE ItemID = @ItemID AND Status IN ('PENDING', 'VERIFYING');
          UPDATE MatchSuggestions SET Status = 'REJECTED' WHERE ItemID = @ItemID AND Status = 'PENDING';
        `);
      return true;
    });
    if (!updated) {
      return res.status(409).json({ message: 'Chỉ người nhặt đang tự giữ đồ mới được xác nhận, và tin phải đã được duyệt.' });
    }

    await addAuditLog('HANDOVER_ITEM', 'Items', id, userId, `Người nhặt xác nhận đã trả đồ #${id} cho chủ, ẩn tin`);
    return res.json(await loadItem(id));
  } catch (error) {
    return res.status(500).json({ message: 'Không thể xác nhận đã trả đồ.', error: (error as Error).message });
  }
});

// PUT /items/:id: cập nhật trạng thái hoặc kho lưu trữ của vật phẩm (Admin/Staff)
router.put('/items/:id', requireStaff, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const { Status, StorageLocationID } = req.body;

  if (Status && !ITEM_STATUSES.includes(Status)) {
    return res.status(400).json({ message: `Trạng thái '${Status}' không hợp lệ.` });
  }
  if (Status === 'RETURNED') {
    return res.status(400).json({ message: 'Hãy trao trả đồ thông qua việc duyệt yêu cầu nhận đồ để có biên bản trao trả.' });
  }

  try {
    const pool = await sql.connect(config);
    const update = await pool.request()
      .input('ItemID', sql.Int, id)
      .input('Status', sql.VarChar(30), Status || null)
      .input('StorageLocationID', sql.Int, StorageLocationID ? Number(StorageLocationID) : null)
      .query(`
        UPDATE Items
        SET Status = ISNULL(@Status, Status),
            StorageLocationID = ISNULL(@StorageLocationID, StorageLocationID),
            UpdatedAt = GETDATE()
        WHERE ItemID = @ItemID
      `);
    if (update.rowsAffected[0] === 0) {
      return res.status(404).json({ message: 'Không tìm thấy vật phẩm' });
    }

    await addAuditLog('UPDATE_ITEM', 'Items', id, req.authUser!.userId, `Cập nhật đồ vật #${id} -> ${Status ?? 'giữ nguyên trạng thái'}`);
    return res.json(await loadItem(id));
  } catch (error) {
    return res.status(500).json({ message: 'Không thể cập nhật trạng thái vật phẩm.', error: (error as Error).message });
  }
});

export default router;
