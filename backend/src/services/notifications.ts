import { sql, config } from '../config/db';

interface NotificationInput {
  userId: number;
  title: string;
  message: string;
  type: string;
  relatedId: number;
}

// Gửi thông báo cho một người dùng. Lỗi chỉ được ghi log để không làm hỏng thao tác chính.
export async function notifyUser({ userId, title, message, type, relatedId }: NotificationInput): Promise<void> {
  try {
    const pool = await sql.connect(config);
    await pool.request()
      .input('UserID', sql.Int, userId)
      .input('Title', sql.NVarChar(200), title)
      .input('Message', sql.NVarChar(sql.MAX), message)
      .input('NotificationType', sql.VarChar(50), type)
      .input('RelatedID', sql.Int, relatedId)
      .query(`
        INSERT INTO Notifications (UserID, Title, Message, NotificationType, RelatedID, IsRead, CreatedAt)
        VALUES (@UserID, @Title, @Message, @NotificationType, @RelatedID, 0, SYSDATETIME())
      `);
  } catch (error) {
    console.error('Notification failed:', error);
  }
}
