import { Request, Response } from 'express';
import { sql, config, addAuditLog } from '../config/db';
import { optionalAuth, requireStaff, isStaffRole } from '../middleware/optionalAuth';
import { notifyUser } from '../services/notifications';
import { createRouter, readText, sendError } from '../utils/http';

const router = createRouter();

// GET /match-suggestions: Admin/Staff xem tất cả, sinh viên chỉ xem gợi ý cho bài báo mất của mình
router.get('/match-suggestions', optionalAuth, async (req: Request, res: Response) => {
  if (!req.authUser) return res.json([]);

  try {
    const pool = await sql.connect(config);
    const request = pool.request();
    let filter = '';
    if (!isStaffRole(req.authUser.roleId)) {
      filter = `WHERE lr.UserID = @UserID AND ms.Status <> 'REJECTED'`;
      request.input('UserID', sql.Int, req.authUser.userId);
    }
    const result = await request.query(`
      SELECT ms.MatchID, lr.LostReportID, lr.Title AS LostTitle, ms.ItemID, i.ItemName,
             ms.MatchScore, ms.Reason, ms.Status, ms.CreatedAt
      FROM MatchSuggestions ms
      INNER JOIN LostReports lr ON ms.LostReportID = lr.LostReportID
      INNER JOIN Items i ON ms.ItemID = i.ItemID
      ${filter}
      ORDER BY ms.MatchScore DESC, ms.CreatedAt DESC
    `);
    return res.json(result.recordset);
  } catch (error) {
    return sendError(res, error, 'Không thể tải gợi ý khớp.');
  }
});

// GET /admin/stats: trả về số liệu thống kê cho dashboard admin
router.get('/admin/stats', requireStaff, async (req: Request, res: Response) => {
  try {
    const pool = await sql.connect(config);
    const [lostStats, foundStats, itemStats, claimStats, userStats, classifiedStats] = await Promise.all([
      pool.request().query(`SELECT COUNT(*) AS totalLost, SUM(CASE WHEN Status = 'PENDING' THEN 1 ELSE 0 END) AS pendingLost FROM LostReports`),
      pool.request().query(`SELECT COUNT(*) AS totalFound, SUM(CASE WHEN Status = 'PENDING' THEN 1 ELSE 0 END) AS pendingFound FROM FoundReports`),
      pool.request().query(`SELECT COUNT(*) AS totalItems, SUM(CASE WHEN i.Status = 'STORED' AND ISNULL(fr.Status, '') NOT IN ('PENDING', 'REJECTED') THEN 1 ELSE 0 END) AS storedItems, SUM(CASE WHEN i.Status = 'RETURNED' THEN 1 ELSE 0 END) AS returnedItems FROM Items i LEFT JOIN FoundReports fr ON fr.ItemID = i.ItemID`),
      pool.request().query(`SELECT COUNT(*) AS pendingClaims FROM Claims WHERE Status IN ('PENDING', 'VERIFYING')`),
      pool.request().query(`SELECT COUNT(*) AS totalUsers FROM Users`),
      pool.request().query(`
        SELECT COUNT(*) AS totalClassified,
               SUM(CASE WHEN Status = 'PENDING' THEN 1 ELSE 0 END) AS pendingClassified,
               SUM(CASE WHEN Status = 'APPROVED' THEN 1 ELSE 0 END) AS activeClassified,
               SUM(CASE WHEN Status = 'IN_PROGRESS' THEN 1 ELSE 0 END) AS inProgressClassified
        FROM ClassifiedPosts
      `)
    ]);

    return res.json({
      totalLost: Number(lostStats.recordset[0]?.totalLost || 0),
      pendingLost: Number(lostStats.recordset[0]?.pendingLost || 0),
      totalFound: Number(foundStats.recordset[0]?.totalFound || 0),
      pendingFound: Number(foundStats.recordset[0]?.pendingFound || 0),
      totalItems: Number(itemStats.recordset[0]?.totalItems || 0),
      storedItems: Number(itemStats.recordset[0]?.storedItems || 0),
      returnedItems: Number(itemStats.recordset[0]?.returnedItems || 0),
      pendingClaims: Number(claimStats.recordset[0]?.pendingClaims || 0),
      totalUsers: Number(userStats.recordset[0]?.totalUsers || 0),
      totalClassified: Number(classifiedStats.recordset[0]?.totalClassified || 0),
      pendingClassified: Number(classifiedStats.recordset[0]?.pendingClassified || 0),
      activeClassified: Number(classifiedStats.recordset[0]?.activeClassified || 0),
      inProgressClassified: Number(classifiedStats.recordset[0]?.inProgressClassified || 0)
    });
  } catch (error) {
    return sendError(res, error, 'Không thể tải thống kê quản trị.');
  }
});

// GET /admin/reports: trả về danh sách báo cáo vi phạm do người dùng gửi
router.get('/admin/reports', requireStaff, async (req: Request, res: Response) => {
  try {
    const pool = await sql.connect(config);
    const result = await pool.request().query(`
      SELECT r.ReportID, r.ReportedByUserID, u.FullName AS ReportedByName, r.Reason,
             r.Status, r.CreatedAt, r.TargetUserID, r.ItemID, r.LostReportID, r.PostID,
             COALESCE(i.ItemName, lr.Title, cp.Title, N'Đối tượng chưa xác định') AS TargetTitle,
             r.HandledBy, r.HandledAt, r.Resolution
      FROM Reports r
      LEFT JOIN Users u ON r.ReportedByUserID = u.UserID
      LEFT JOIN Items i ON r.ItemID = i.ItemID
      LEFT JOIN LostReports lr ON r.LostReportID = lr.LostReportID
      LEFT JOIN ClassifiedPosts cp ON r.PostID = cp.PostID
      ORDER BY r.CreatedAt DESC
    `);
    return res.json(result.recordset);
  } catch (error) {
    return sendError(res, error, 'Không thể tải báo cáo vi phạm.');
  }
});

// PUT /admin/reports/:id/status: Xử lý báo cáo vi phạm (PROCESSING / RESOLVED / REJECTED)
router.put('/admin/reports/:id/status', requireStaff, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const { Status } = req.body;
  const Resolution = readText(req.body.Resolution, 'Kết quả xử lý', 2000);
  const staffId = req.authUser!.userId;

  if (!['PROCESSING', 'RESOLVED', 'REJECTED'].includes(Status)) {
    return res.status(400).json({ message: `Trạng thái '${Status}' không hợp lệ.` });
  }

  try {
    const pool = await sql.connect(config);
    const update = await pool.request()
      .input('ReportID', sql.Int, id)
      .input('Status', sql.VarChar(30), Status)
      .input('HandledBy', sql.Int, staffId)
      .input('Resolution', sql.NVarChar(sql.MAX), Resolution)
      .query(`
        UPDATE Reports
        SET Status = @Status, HandledBy = @HandledBy, HandledAt = SYSDATETIME(), Resolution = @Resolution
        OUTPUT INSERTED.ReportedByUserID
        WHERE ReportID = @ReportID AND Status IN ('PENDING', 'PROCESSING')
      `);
    if (update.recordset.length === 0) {
      return res.status(409).json({ message: 'Báo cáo không tồn tại hoặc đã được xử lý xong.' });
    }

    await addAuditLog('RESOLVE_REPORT', 'Reports', id, staffId, `Xử lý báo cáo vi phạm #${id} -> ${Status}`);
    if (Status !== 'PROCESSING') {
      await notifyUser({
        userId: update.recordset[0].ReportedByUserID,
        title: Status === 'RESOLVED' ? 'Báo cáo của bạn đã được xử lý' : 'Báo cáo của bạn không được chấp nhận',
        message: Resolution || (Status === 'RESOLVED' ? 'Ban quản trị đã xử lý vi phạm bạn báo cáo. Cảm ơn bạn!' : 'Ban quản trị không tìm thấy vi phạm.'),
        type: `REPORT_${Status}`,
        relatedId: id
      });
    }
    return res.json({ message: 'Đã cập nhật trạng thái báo cáo thành công.' });
  } catch (error) {
    return sendError(res, error, 'Không thể cập nhật báo cáo.');
  }
});

// GET /admin/logs: trả về nhật ký hệ thống (audit logs)
router.get('/admin/logs', requireStaff, async (req: Request, res: Response) => {
  try {
    const pool = await sql.connect(config);
    const result = await pool.request().query(`
      SELECT a.LogID, a.Action, a.EntityName, a.EntityID, a.UserID, a.NewValue AS Details, a.CreatedAt
      FROM AuditLogs a
      ORDER BY a.CreatedAt DESC
    `);
    return res.json(result.recordset);
  } catch (error) {
    return sendError(res, error, 'Không thể tải nhật ký hệ thống.');
  }
});

export default router;
