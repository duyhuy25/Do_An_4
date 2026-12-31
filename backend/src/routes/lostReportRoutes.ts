import { Request, Response } from 'express';
import { sql, config, addAuditLog, withTransaction } from '../config/db';
import { uploadImages, removeUploadedFiles, removeStoredImages } from '../middleware/uploadImages';
import { optionalAuth, requireAuth, requireStaff, isStaffRole } from '../middleware/optionalAuth';
import { generateMatchSuggestions } from '../services/matching';
import { notifyUser } from '../services/notifications';
import { HttpError, assertActive, createRouter, readMoney, readPastDate, readRequiredId, readId, readText, sendError } from '../utils/http';

const router = createRouter();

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

// Nhân viên chỉ được chuyển trạng thái theo các bước này.
const LOST_TRANSITIONS: Record<string, string[]> = {
  APPROVED: ['PENDING'],
  REJECTED: ['PENDING'],
  FOUND: ['APPROVED'],
  CLOSED: ['APPROVED']
};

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

    // Tin chờ duyệt, bị từ chối hoặc đã ẩn (CLOSED) chỉ hiển thị với tác giả và Admin/Staff.
    if (!isStaffRole(req.authUser?.roleId)) {
      query += ` AND (lr.Status IN ('APPROVED', 'FOUND')`;
      if (req.authUser) {
        query += ' OR lr.UserID = @viewerUserId';
        request.input('viewerUserId', sql.Int, req.authUser.userId);
      }
      query += ')';
    }

    if (search) {
      query += ` AND (LOWER(lr.Title) LIKE '%' + LOWER(@search) + '%' OR LOWER(lr.Description) LIKE '%' + LOWER(@search) + '%')`;
      request.input('search', sql.NVarChar(200), search.toString().slice(0, 200));
    }
    if (categoryId) {
      query += ` AND lr.CategoryID = @categoryId`;
      request.input('categoryId', sql.Int, readId(categoryId, 'Danh mục'));
    }
    if (status) {
      query += ` AND lr.Status = @status`;
      request.input('status', sql.VarChar(30), status.toString());
    }

    query += ' ORDER BY lr.CreatedAt DESC';
    const result = await request.query(query);
    // Khách chưa đăng nhập không thấy số điện thoại của người đăng.
    if (!req.authUser) {
      for (const report of result.recordset) report.UserPhone = null;
    }
    return res.json(result.recordset);
  } catch (error) {
    return sendError(res, error, 'Không thể tải báo mất đồ.');
  }
});

// POST /lost-reports: tạo báo mất mới (kèm upload ảnh)
router.post('/lost-reports', requireAuth, uploadImages.array('images', 10), async (req: Request, res: Response) => {
  const files = req.files as Express.Multer.File[] | undefined;
  const userId = req.authUser!.userId;
  const categoryId = readRequiredId(req.body.CategoryID, 'Danh mục');
  const locationId = readId(req.body.LocationID, 'Địa điểm');
  const title = readText(req.body.Title, 'Tiêu đề', 200, true);
  const description = readText(req.body.Description, 'Mô tả', 5000);
  const features = readText(req.body.DistinguishingFeatures, 'Đặc điểm nhận dạng', 2000);
  const lostDate = readPastDate(req.body.LostDate, 'Ngày mất');
  const reward = readMoney(req.body.RewardAmount, 'Tiền hậu tạ') ?? 0;

  try {
    const lostReportId = await withTransaction(async (newRequest) => {
      await assertActive(newRequest, 'Categories', categoryId);
      await assertActive(newRequest, 'Locations', locationId);
      const insert = await newRequest()
        .input('UserID', sql.Int, userId)
        .input('CategoryID', sql.Int, categoryId)
        .input('LocationID', sql.Int, locationId)
        .input('Title', sql.NVarChar(200), title)
        .input('Description', sql.NVarChar(sql.MAX), description)
        .input('LostDate', sql.DateTime2, lostDate)
        .input('DistinguishingFeatures', sql.NVarChar(sql.MAX), features)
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

    await addAuditLog('CREATE_LOST_REPORT', 'LostReports', lostReportId, userId, `Báo mất đồ: ${title}`);
    return res.status(201).json(await loadLostReport(lostReportId));
  } catch (error) {
    removeUploadedFiles(files);
    return sendError(res, error, 'Không thể tạo báo mất đồ.');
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
    return sendError(res, error, 'Không thể hoàn tất tin báo mất.');
  }
});

// PUT /lost-reports/:id/visibility: người đăng ẩn tin (CLOSED) hoặc hiện lại (chờ duyệt lại)
router.put('/lost-reports/:id/visibility', requireAuth, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const userId = req.authUser!.userId;
  const { Hidden } = req.body;
  if (typeof Hidden !== 'boolean') return res.status(400).json({ message: 'Thiếu lựa chọn ẩn hoặc hiện lại tin.' });

  try {
    await withTransaction(async (newRequest) => {
      const update = await newRequest()
        .input('LostReportID', sql.Int, id)
        .input('UserID', sql.Int, userId)
        .input('Hidden', sql.Bit, Hidden)
        .query(`
          UPDATE LostReports
          SET Status = CASE WHEN @Hidden = 1 THEN 'CLOSED' ELSE 'PENDING' END, UpdatedAt = GETDATE()
          WHERE LostReportID = @LostReportID AND UserID = @UserID
            AND ((@Hidden = 1 AND Status IN ('PENDING', 'APPROVED')) OR (@Hidden = 0 AND Status = 'CLOSED'))
        `);
      if (update.rowsAffected[0] === 0) {
        throw new HttpError(409, Hidden
          ? 'Chỉ người đăng mới được ẩn tin, và tin phải đang hiển thị hoặc chờ duyệt.'
          : 'Chỉ người đăng mới được hiện lại tin, và tin phải đang ẩn.');
      }
      // Xóa gợi ý còn chờ để khi hiện lại hệ thống so khớp lại từ đầu.
      if (Hidden) {
        await newRequest().input('LostReportID', sql.Int, id)
          .query(`DELETE FROM MatchSuggestions WHERE LostReportID = @LostReportID AND Status = 'PENDING'`);
      }
    });
    await addAuditLog(Hidden ? 'HIDE_LOST_REPORT' : 'RELIST_LOST_REPORT', 'LostReports', id, userId, `Người đăng ${Hidden ? 'ẩn' : 'hiện lại'} tin báo mất #${id}`);
    return res.json(await loadLostReport(id));
  } catch (error) {
    return sendError(res, error, 'Không thể ẩn hoặc hiện lại tin báo mất.');
  }
});

// DELETE /lost-reports/:id: người đăng xóa hẳn tin báo mất của mình
router.delete('/lost-reports/:id', requireAuth, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const userId = req.authUser!.userId;

  try {
    const { title, images } = await withTransaction(async (newRequest) => {
      const report = (await newRequest().input('LostReportID', sql.Int, id).query(`
        SELECT lr.UserID, lr.Title,
               (SELECT COUNT(*) FROM Reports r WHERE r.LostReportID = lr.LostReportID AND r.Status IN ('PENDING', 'PROCESSING')) AS OpenReports,
               (SELECT COUNT(*) FROM MatchSuggestions ms WHERE ms.LostReportID = lr.LostReportID AND ms.Status = 'CONFIRMED') AS Confirmed
        FROM LostReports lr WITH (UPDLOCK)
        WHERE lr.LostReportID = @LostReportID
      `)).recordset[0];
      if (!report) throw new HttpError(404, 'Không tìm thấy báo mất đồ.');
      if (report.UserID !== userId) throw new HttpError(403, 'Chỉ người đăng mới được xóa tin.');
      if (report.OpenReports > 0) throw new HttpError(409, 'Tin đang có báo cáo vi phạm chờ xử lý nên chưa thể xóa. Bạn có thể ẩn tin.');
      if (report.Confirmed > 0) throw new HttpError(409, 'Tin đã gắn với một lần trao trả đồ nên được giữ lại làm lịch sử.');

      const stored = await newRequest().input('LostReportID', sql.Int, id).query('SELECT ImageURL FROM ItemImages WHERE LostReportID = @LostReportID');
      await newRequest().input('LostReportID', sql.Int, id).query(`
        UPDATE Reports SET LostReportID = NULL WHERE LostReportID = @LostReportID;
        DELETE FROM MatchSuggestions WHERE LostReportID = @LostReportID;
        DELETE FROM ItemImages WHERE LostReportID = @LostReportID;
        DELETE FROM LostReports WHERE LostReportID = @LostReportID;
      `);
      return { title: report.Title as string, images: stored.recordset.map((row) => row.ImageURL as string) };
    });

    removeStoredImages(images);
    await addAuditLog('DELETE_LOST_REPORT', 'LostReports', id, userId, `Người đăng xóa tin báo mất #${id}: ${title}`);
    return res.json({ message: 'Đã xóa tin báo mất.' });
  } catch (error) {
    return sendError(res, error, 'Không thể xóa tin báo mất.');
  }
});

// PUT /lost-reports/:id/status: cập nhật trạng thái báo mất (Admin/Staff)
router.put('/lost-reports/:id/status', requireStaff, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const { Status } = req.body;
  const staffId = req.authUser!.userId;

  const allowedFrom = LOST_TRANSITIONS[Status];
  if (!allowedFrom) {
    return res.status(400).json({ message: `Trạng thái '${Status}' không hợp lệ.` });
  }

  try {
    const report = await withTransaction(async (newRequest) => {
      const current = (await newRequest().input('LostReportID', sql.Int, id).query(`
        SELECT UserID, Title, Status FROM LostReports WITH (UPDLOCK) WHERE LostReportID = @LostReportID
      `)).recordset[0];
      if (!current) throw new HttpError(404, 'Không tìm thấy báo mất đồ.');
      if (!allowedFrom.includes(current.Status)) {
        throw new HttpError(409, allowedFrom.includes('PENDING')
          ? 'Bài báo mất này đã được duyệt hoặc từ chối trước đó.'
          : 'Chỉ bài báo mất đang hiển thị mới có thể kết thúc.');
      }

      await newRequest()
        .input('Status', sql.VarChar(30), Status)
        .input('ApprovedBy', sql.Int, allowedFrom.includes('PENDING') ? staffId : null)
        .input('LostReportID', sql.Int, id)
        .query(`
          UPDATE LostReports
          SET Status = @Status,
              ApprovedBy = ISNULL(@ApprovedBy, ApprovedBy),
              ApprovedAt = CASE WHEN @ApprovedBy IS NOT NULL THEN GETDATE() ELSE ApprovedAt END,
              UpdatedAt = GETDATE()
          WHERE LostReportID = @LostReportID;

          IF @Status IN ('FOUND', 'CLOSED')
            UPDATE MatchSuggestions SET Status = 'REJECTED' WHERE LostReportID = @LostReportID AND Status = 'PENDING';
        `);
      return current;
    });

    const outcome = {
      APPROVED: ['Bài báo mất đã được duyệt', 'đã được duyệt và đang hiển thị công khai.'],
      REJECTED: ['Bài báo mất bị từ chối', 'không được duyệt. Bạn có thể đăng lại với thông tin đầy đủ hơn.'],
      FOUND: ['Bài báo mất đã hoàn tất', 'đã được nhân viên đánh dấu là tìm thấy đồ.'],
      CLOSED: ['Bài báo mất đã đóng', 'đã được nhân viên đóng lại.']
    }[Status as 'APPROVED' | 'REJECTED' | 'FOUND' | 'CLOSED'];
    await notifyUser({
      userId: report.UserID,
      title: outcome[0],
      message: `Bài "${report.Title}" ${outcome[1]}`,
      type: `LOST_REPORT_${Status}`,
      relatedId: id
    });
    if (Status === 'APPROVED') {
      await generateMatchSuggestions({ lostReportId: id });
    }

    await addAuditLog('UPDATE_LOST_REPORT_STATUS', 'LostReports', id, staffId, `Cập nhật trạng thái báo mất -> ${Status}`);
    return res.json(await loadLostReport(id));
  } catch (error) {
    return sendError(res, error, 'Không thể cập nhật trạng thái báo mất.');
  }
});

export default router;
