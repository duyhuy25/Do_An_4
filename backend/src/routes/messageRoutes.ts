import express, { Request, Response } from 'express';
import { sql, config } from '../config/db';
import { requireAuth } from '../middleware/optionalAuth';

const router = express.Router();

const MAX_MESSAGE_LENGTH = 2000;

// GET /messages: tin nhắn của người đang đăng nhập (cả gửi và nhận)
router.get('/messages', requireAuth, async (req: Request, res: Response) => {
  try {
    const pool = await sql.connect(config);
    const result = await pool.request()
      .input('UserID', sql.Int, req.authUser!.userId)
      .query(`
        SELECT m.MessageID, m.SenderID, m.ReceiverID, m.Content, m.IsRead, m.CreatedAt,
               s.FullName AS SenderName, s.AvatarURL AS SenderAvatar,
               r.FullName AS ReceiverName, r.AvatarURL AS ReceiverAvatar
        FROM Messages m
        JOIN Users s ON m.SenderID = s.UserID
        JOIN Users r ON m.ReceiverID = r.UserID
        WHERE m.SenderID = @UserID OR m.ReceiverID = @UserID
        ORDER BY m.CreatedAt ASC
      `);
    return res.json(result.recordset);
  } catch (error) {
    return res.status(500).json({ message: 'Lỗi khi tải tin nhắn.', error: (error as Error).message });
  }
});

// POST /messages: gửi tin nhắn mới (người gửi luôn là người đang đăng nhập)
router.post('/messages', requireAuth, async (req: Request, res: Response) => {
  const senderId = req.authUser!.userId;
  const receiverId = Number(req.body.ReceiverID);
  const content = typeof req.body.Content === 'string' ? req.body.Content.trim() : '';

  if (!receiverId || !content) {
    return res.status(400).json({ message: 'Thiếu người nhận hoặc nội dung tin nhắn.' });
  }
  if (receiverId === senderId) {
    return res.status(400).json({ message: 'Không thể tự gửi tin nhắn cho chính mình.' });
  }
  if (content.length > MAX_MESSAGE_LENGTH) {
    return res.status(400).json({ message: `Tin nhắn tối đa ${MAX_MESSAGE_LENGTH} ký tự.` });
  }

  try {
    const pool = await sql.connect(config);
    const receiver = await pool.request()
      .input('UserID', sql.Int, receiverId)
      .query('SELECT UserID FROM Users WHERE UserID = @UserID AND IsActive = 1');
    if (receiver.recordset.length === 0) {
      return res.status(404).json({ message: 'Người nhận không tồn tại.' });
    }

    const result = await pool.request()
      .input('SenderID', sql.Int, senderId)
      .input('ReceiverID', sql.Int, receiverId)
      .input('Content', sql.NVarChar(sql.MAX), content)
      .query(`
        INSERT INTO Messages (SenderID, ReceiverID, Content)
        OUTPUT INSERTED.*
        VALUES (@SenderID, @ReceiverID, @Content)
      `);
    return res.status(201).json(result.recordset[0]);
  } catch (error) {
    return res.status(500).json({ message: 'Lỗi khi gửi tin nhắn.', error: (error as Error).message });
  }
});

// PUT /messages/read: đánh dấu đã đọc các tin mà đối tác (SenderID) gửi cho người đang đăng nhập
router.put('/messages/read', requireAuth, async (req: Request, res: Response) => {
  const partnerId = Number(req.body.SenderID);
  if (!partnerId) {
    return res.status(400).json({ message: 'Thiếu người gửi.' });
  }

  try {
    const pool = await sql.connect(config);
    await pool.request()
      .input('SenderID', sql.Int, partnerId)
      .input('ReceiverID', sql.Int, req.authUser!.userId)
      .query(`
        UPDATE Messages
        SET IsRead = 1
        WHERE SenderID = @SenderID AND ReceiverID = @ReceiverID AND IsRead = 0
      `);
    return res.json({ success: true });
  } catch (error) {
    return res.status(500).json({ message: 'Lỗi khi cập nhật trạng thái tin nhắn.', error: (error as Error).message });
  }
});

export default router;
