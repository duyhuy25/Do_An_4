import { Router, Request, Response } from 'express';
import { sql, config } from '../config/db';
import { requireAuth } from '../middleware/optionalAuth';

const router = Router();

// GET /notifications: 50 thông báo mới nhất của người đang đăng nhập.
// AgeSeconds do SQL Server tính nên không phụ thuộc múi giờ của trình duyệt.
router.get('/notifications', requireAuth, async (req: Request, res: Response) => {
  try {
    const pool = await sql.connect(config);
    const result = await pool.request()
      .input('UserID', sql.Int, req.authUser!.userId)
      .query(`
        SELECT TOP 50 NotificationID, Title, Message, NotificationType, RelatedID, IsRead,
               DATEDIFF(SECOND, CreatedAt, SYSDATETIME()) AS AgeSeconds
        FROM Notifications
        WHERE UserID = @UserID
        ORDER BY CreatedAt DESC, NotificationID DESC
      `);
    return res.json(result.recordset);
  } catch (error) {
    return res.status(500).json({ message: 'Không thể tải thông báo.', error: (error as Error).message });
  }
});

// PUT /notifications/read: đánh dấu đã đọc một thông báo (NotificationID) hoặc tất cả nếu không truyền
router.put('/notifications/read', requireAuth, async (req: Request, res: Response) => {
  const notificationId = Number(req.body?.NotificationID) || null;

  try {
    const pool = await sql.connect(config);
    await pool.request()
      .input('UserID', sql.Int, req.authUser!.userId)
      .input('NotificationID', sql.Int, notificationId)
      .query(`
        UPDATE Notifications
        SET IsRead = 1
        WHERE UserID = @UserID AND IsRead = 0
          AND (@NotificationID IS NULL OR NotificationID = @NotificationID)
      `);
    return res.json({ success: true });
  } catch (error) {
    return res.status(500).json({ message: 'Không thể cập nhật thông báo.', error: (error as Error).message });
  }
});

export default router;
