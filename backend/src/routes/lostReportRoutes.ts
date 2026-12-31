import { Router, Request, Response } from 'express';
import { sql, config, addAuditLog, withTransaction } from '../config/db';
import { uploadImages, removeUploadedFiles } from '../middleware/uploadImages';
import { optionalAuth, requireAuth, requireStaff, isStaffRole } from '../middleware/optionalAuth';
import { generateMatchSuggestions } from '../services/matching';

const router = Router();

const LOST_SELECT = `
  SELECT lr.LostReportID, lr.UserID, u.FullName AS UserName, u.Phone AS UserPhone,
         lr.CategoryID, c.CategoryName, lr.LocationID, l.LocationName,
         lr.Title, lr.Description, lr.LostDate, lr.DistinguishingFeatures,
         lr.RewardAmount, lr.Status, lr.ApprovedBy, lr.ApprovedAt, lr.CreatedAt,
         image.ImageURL
  FROM LostReports lr
  LEFT JOIN Users u ON lr.UserID = u.UserID
  LEFT JOIN Categories c ON lr.CategoryID = c.CategoryID
  LEFT JOIN Locations l ON lr.LocationID = l.LocationID
  OUTER APPLY (SELECT TOP 1 ImageURL FROM ItemImages WHERE LostReportID = lr.LostReportID ORDER BY IsPrimary DESC, ImageID) image
`;

const LOST_STATUSES = ['APPROVED', 'REJECTED', 'FOUND', 'CLOSED'];

async function loadLostReport(id: number) {
  const pool = await sql.connect(config);
  const result = await pool.request().input('LostReportID', sql.Int, id).query(`${LOST_SELECT} WHERE lr.LostReportID = @LostReportID`);
  return result.recordset[0];
}

// GET /lost-reports: lấy danh sách báo mất (hỗ trợ tìm kiếm và lọc)
router.get('/lost-reports', optionalAuth, async (req: Request, res: Response) => {
  const { search, categoryId, status } = req.query;

  try {
    const pool = await sql.connect(config);
    let query = `${LOST_SELECT} WHERE 1 = 1`;
    const request = pool.request();

    // Tin chờ duyệt / bị từ chối chỉ hiển thị với tác giả và Admin/Staff.
    if (!isStaffRole(req.authUser?.roleId)) {
      query += ` AND (lr.Status IN ('APPROVED', 'FOUND', 'CLOSED')`;
      if (req.authUser) {
        query += ' OR lr.UserID = @viewerUserId';
        request.input('viewerUserId', sql.Int, req.authUser.userId);
      }
      query += ')';
    }

    if (search) {
      query += ` AND (LOWER(lr.Title) LIKE '%' + LOWER(@search) + '%' OR LOWER(lr.Description) LIKE '%' + LOWER(@search) + '%')`;
      request.input('search', sql.NVarChar(200), search.toString());
    }
    if (categoryId) {
      query += ` AND lr.CategoryID = @categoryId`;
      request.input('categoryId', sql.Int, Number(categoryId));
    }
    if (status) {
      query += ` AND lr.Status = @status`;
      request.input('status', sql.VarChar(30), status.toString());
    }

    query += ' ORDER BY lr.CreatedAt DESC';
    const result = await request.query(query);
    return res.json(result.recordset);
  } catch (error) {
    return res.status(500).json({ message: 'Không thể tải báo mất đồ.', error: (error as Error).message });
  }
});

// POST /lost-reports: tạo báo mất mới (kèm upload ảnh)
router.post('/lost-reports', requireAuth, uploadImages.array('images', 10), async (req: Request, res: Response) => {
  const { CategoryID, LocationID, Title, Description, LostDate, DistinguishingFeatures, RewardAmount } = req.body;
  const files = req.files as Express.Multer.File[] | undefined;
  const userId = req.authUser!.userId;

  const reward = RewardAmount === undefined || RewardAmount === '' ? 0 : Number(RewardAmount);
  let validationError = '';
  if (!CategoryID || !Title?.trim()) validationError = 'Thiếu thông tin bắt buộc.';
  else if (Number.isNaN(reward) || reward < 0) validationError = 'Tiền hậu tạ không hợp lệ.';
  else if (LostDate && new Date(LostDate).getTime() > Date.now() + 60 * 1000) validationError = 'Ngày mất không thể ở tương lai.';

  if (validationError) {
    removeUploadedFiles(files);
    return res.status(400).json({ message: validationError });
  }

  try {
    const lostReportId = await withTransaction(async (newRequest) => {
      const insert = await newRequest()
        .input('UserID', sql.Int, userId)
        .input('CategoryID', sql.Int, Number(CategoryID))
        .input('LocationID', sql.Int, LocationID ? Number(LocationID) : null)
        .input('Title', sql.NVarChar(200), Title.trim())
        .input('Description', sql.NVarChar(sql.MAX), Description || '')
        .input('LostDate', sql.DateTime2, LostDate ? new Date(LostDate) : new Date())
        .input('DistinguishingFeatures', sql.NVarChar(sql.MAX), DistinguishingFeatures || '')
        .input('RewardAmount', sql.Decimal(12, 2), reward)
        .query(`INSERT INTO LostReports (UserID, CategoryID, LocationID, Title, Description, LostDate, DistinguishingFeatures, RewardAmount, Status, ApprovedBy, ApprovedAt, CreatedAt)
                OUTPUT INSERTED.LostReportID
                VALUES (@UserID, @CategoryID, @LocationID, @Title, @Description, @LostDate, @DistinguishingFeatures, @RewardAmount, 'PENDING', NULL, NULL, GETDATE())`);

      const newId: number = insert.recordset[0].LostReportID;
      for (const [index, image] of (files || []).entries()) {
        await newRequest()
          .input('LostReportID', sql.Int, newId)
          .input('ImageURL', sql.VarChar(500), `/uploads/${image.filename}`)
          .input('IsPrimary', sql.Bit, index === 0)
          .query('INSERT INTO ItemImages (LostReportID, ImageURL, IsPrimary) VALUES (@LostReportID, @ImageURL, @IsPrimary)');
      }
      return newId;
    });

    await addAuditLog('CREATE_LOST_REPORT', 'LostReports', lostReportId, userId, `Báo mất đồ: ${Title}`);
    return res.status(201).json(await loadLostReport(lostReportId));
  } catch (error) {
    removeUploadedFiles(files);
    return res.status(500).json({ message: 'Không thể tạo báo mất đồ.', error: (error as Error).message });
  }
});

// PUT /lost-reports/:id/complete: người đăng xác nhận đã nhận lại đồ, tin được ẩn khỏi danh sách
router.put('/lost-reports/:id/complete', requireAuth, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const userId = req.authUser!.userId;

  try {
    const updated = await withTransaction(async (newRequest) => {
      const update = await newRequest()
        .input('LostReportID', sql.Int, id)
        .input('UserID', sql.Int, userId)
        .query(`
          UPDATE LostReports
          SET Status = 'FOUND', UpdatedAt = GETDATE()
          WHERE LostReportID = @LostReportID AND UserID = @UserID AND Status = 'APPROVED'
        `);
      if (update.rowsAffected[0] === 0) return false;

      // Đã tìm thấy đồ nên các gợi ý trùng khớp còn chờ không còn cần nữa.
      await newRequest()
        .input('LostReportID', sql.Int, id)
        .query(`UPDATE MatchSuggestions SET Status = 'REJECTED' WHERE LostReportID = @LostReportID AND Status = 'PENDING'`);
      return true;
    });
    if (!updated) {
      return res.status(409).json({ message: 'Chỉ người đăng mới được hoàn tất tin, và tin phải đang hiển thị.' });
    }

    await addAuditLog('COMPLETE_LOST_REPORT', 'LostReports', id, userId, `Người đăng xác nhận đã nhận lại đồ, ẩn tin báo mất #${id}`);
    return res.json(await loadLostReport(id));
  } catch (error) {
    return res.status(500).json({ message: 'Không thể hoàn tất tin báo mất.', error: (error as Error).message });
  }
});

// PUT /lost-reports/:id/status: cập nhật trạng thái báo mất (Admin/Staff)
router.put('/lost-reports/:id/status', requireStaff, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const { Status } = req.body;
  const staffId = req.authUser!.userId;

  if (!LOST_STATUSES.includes(Status)) {
    return res.status(400).json({ message: `Trạng thái '${Status}' không hợp lệ.` });
  }

  try {
    const pool = await sql.connect(config);
    const reportCheck = await pool.request().input('LostReportID', sql.Int, id).query('SELECT Status FROM LostReports WHERE LostReportID = @LostReportID');
    const current = reportCheck.recordset[0];
    if (!current) {
      return res.status(404).json({ message: 'Không tìm thấy báo mất đồ.' });
    }
    if (['APPROVED', 'REJECTED'].includes(Status) && current.Status !== 'PENDING') {
      return res.status(409).json({ message: 'Bài báo mất này đã được duyệt hoặc từ chối trước đó.' });
    }

    const isReview = ['APPROVED', 'REJECTED'].includes(Status);
    await pool.request()
      .input('Status', sql.VarChar(30), Status)
      .input('ApprovedBy', sql.Int, isReview ? staffId : null)
      .input('LostReportID', sql.Int, id)
      .query(`
        UPDATE LostReports
        SET Status = @Status,
            ApprovedBy = ISNULL(@ApprovedBy, ApprovedBy),
            ApprovedAt = CASE WHEN @ApprovedBy IS NOT NULL THEN GETDATE() ELSE ApprovedAt END,
            UpdatedAt = GETDATE()
        WHERE LostReportID = @LostReportID
      `);

    if (Status === 'APPROVED') {
      await generateMatchSuggestions({ lostReportId: id });
    }

    await addAuditLog('UPDATE_LOST_REPORT_STATUS', 'LostReports', id, staffId, `Cập nhật trạng thái báo mất -> ${Status}`);
    return res.json(await loadLostReport(id));
  } catch (error) {
    return res.status(500).json({ message: 'Không thể cập nhật trạng thái báo mất.', error: (error as Error).message });
  }
});

export default router;
