import { Router, Request, Response } from 'express';
import { sql, config, addAuditLog, withTransaction } from '../config/db';
import { requireAuth, requireStaff, isStaffRole } from '../middleware/optionalAuth';

const router = Router();

const CLAIM_SELECT = `
  SELECT c.ClaimID, c.ItemID, i.ItemName, i.TrackingCode, i.Status AS ItemStatus,
         i.StorageLocationID, s.StorageName,
         c.UserID, u.FullName AS UserName, u.Email AS UserEmail,
         u.Phone AS UserPhone, c.ClaimReason, c.OwnershipEvidence, c.Status,
         c.SubmittedAt, c.ReviewedBy, c.ReviewedAt, c.RejectionReason,
         ret.ReturnDate, ret.ReturnMethod, ret.Notes AS ReturnNotes
  FROM Claims c
  INNER JOIN Items i ON c.ItemID = i.ItemID
  LEFT JOIN StorageLocations s ON i.StorageLocationID = s.StorageLocationID
  INNER JOIN Users u ON c.UserID = u.UserID
  LEFT JOIN Returns ret ON c.ClaimID = ret.ClaimID
`;

const CLOSED_ITEM_STATUSES = ['RETURNED', 'CLAIMED', 'EXPIRED', 'DISPOSED'];

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function loadClaim(claimId: number) {
  const pool = await sql.connect(config);
  const result = await pool.request().input('ClaimID', sql.Int, claimId).query(`${CLAIM_SELECT} WHERE c.ClaimID = @ClaimID`);
  return result.recordset[0];
}

// GET /claims: Admin/Staff xem tất cả, sinh viên chỉ xem yêu cầu của chính mình
router.get('/claims', requireAuth, async (req: Request, res: Response) => {
  try {
    const pool = await sql.connect(config);
    const request = pool.request();
    let query = CLAIM_SELECT;
    if (!isStaffRole(req.authUser!.roleId)) {
      query += ' WHERE c.UserID = @UserID';
      request.input('UserID', sql.Int, req.authUser!.userId);
    }
    const result = await request.query(`${query} ORDER BY c.SubmittedAt DESC`);
    return res.json(result.recordset);
  } catch (error) {
    return res.status(500).json({ message: 'Không thể tải yêu cầu nhận đồ.', error: (error as Error).message });
  }
});

// POST /claims: tạo yêu cầu nhận đồ (người dùng gửi bằng chứng)
router.post('/claims', requireAuth, async (req: Request, res: Response) => {
  const { ItemID, ClaimReason, OwnershipEvidence } = req.body;
  const userId = req.authUser!.userId;

  if (!ItemID) {
    return res.status(400).json({ message: 'Thiếu thông tin vật phẩm.' });
  }
  if (!OwnershipEvidence?.trim() && !ClaimReason?.trim()) {
    return res.status(400).json({ message: 'Vui lòng mô tả bằng chứng chứng minh bạn là chủ sở hữu.' });
  }

  try {
    const pool = await sql.connect(config);
    const itemRes = await pool.request().input('ItemID', sql.Int, Number(ItemID)).query(`
      SELECT i.ItemID, i.ItemName, i.Status, fr.FoundByUserID, fr.Status AS FoundReportStatus
      FROM Items i
      LEFT JOIN FoundReports fr ON fr.ItemID = i.ItemID
      WHERE i.ItemID = @ItemID
    `);
    const item = itemRes.recordset[0];

    if (!item || ['PENDING', 'REJECTED'].includes(item.FoundReportStatus)) {
      return res.status(404).json({ message: 'Không tìm thấy vật phẩm.' });
    }
    if (CLOSED_ITEM_STATUSES.includes(item.Status)) {
      return res.status(409).json({ message: 'Vật phẩm này đã được trao trả hoặc không còn nhận yêu cầu.' });
    }
    if (item.FoundByUserID === userId) {
      return res.status(400).json({ message: 'Bạn là người nhặt được món đồ này nên không thể gửi yêu cầu nhận lại.' });
    }

    const duplicate = await pool.request()
      .input('ItemID', sql.Int, Number(ItemID))
      .input('UserID', sql.Int, userId)
      .query(`SELECT TOP 1 ClaimID FROM Claims WHERE ItemID = @ItemID AND UserID = @UserID AND Status IN ('PENDING', 'VERIFYING')`);
    if (duplicate.recordset.length > 0) {
      return res.status(409).json({ message: 'Bạn đã gửi yêu cầu nhận món đồ này và đang chờ xử lý.' });
    }

    const insert = await pool.request()
      .input('ItemID', sql.Int, Number(ItemID))
      .input('UserID', sql.Int, userId)
      .input('ClaimReason', sql.NVarChar(sql.MAX), ClaimReason || '')
      .input('OwnershipEvidence', sql.NVarChar(sql.MAX), OwnershipEvidence || '')
      .query(`INSERT INTO Claims (ItemID, UserID, ClaimReason, OwnershipEvidence, Status, SubmittedAt)
              OUTPUT INSERTED.ClaimID
              VALUES (@ItemID, @UserID, @ClaimReason, @OwnershipEvidence, 'PENDING', GETDATE())`);

    const claimId = insert.recordset[0].ClaimID;
    await addAuditLog('CREATE_CLAIM', 'Claims', claimId, userId, `Yêu cầu nhận đồ: ${item.ItemName}`);
    return res.status(201).json(await loadClaim(claimId));
  } catch (error) {
    return res.status(500).json({ message: 'Không thể tạo yêu cầu nhận đồ.', error: (error as Error).message });
  }
});

// PUT /claims/:id/status: Admin/Staff xử lý yêu cầu nhận đồ (duyệt & trao trả / từ chối)
router.put('/claims/:id/status', requireStaff, async (req: Request, res: Response) => {
  const claimId = Number(req.params.id);
  const { Status, RejectionReason, ReturnNotes } = req.body;
  const staffId = req.authUser!.userId;

  if (!['APPROVED', 'REJECTED'].includes(Status)) {
    return res.status(400).json({ message: 'Trạng thái chỉ được là APPROVED hoặc REJECTED.' });
  }

  try {
    await withTransaction(async (newRequest) => {
      // UPDLOCK để hai nhân viên không duyệt cùng lúc cho cùng một món đồ.
      const claimRes = await newRequest().input('ClaimID', sql.Int, claimId).query(`
        SELECT c.ClaimID, c.ItemID, c.UserID, c.Status, i.Status AS ItemStatus
        FROM Claims c WITH (UPDLOCK, ROWLOCK)
        INNER JOIN Items i WITH (UPDLOCK, ROWLOCK) ON i.ItemID = c.ItemID
        WHERE c.ClaimID = @ClaimID
      `);
      const claim = claimRes.recordset[0];
      if (!claim) throw new HttpError(404, 'Không tìm thấy yêu cầu nhận đồ.');
      if (!['PENDING', 'VERIFYING'].includes(claim.Status)) {
        throw new HttpError(409, 'Yêu cầu này đã được xử lý trước đó.');
      }

      if (Status === 'REJECTED') {
        await newRequest()
          .input('ClaimID', sql.Int, claimId)
          .input('ReviewedBy', sql.Int, staffId)
          .input('RejectionReason', sql.NVarChar(sql.MAX), RejectionReason?.trim() || 'Bằng chứng chưa đủ để xác minh quyền sở hữu.')
          .query(`UPDATE Claims SET Status = 'REJECTED', ReviewedBy = @ReviewedBy, ReviewedAt = GETDATE(), RejectionReason = @RejectionReason WHERE ClaimID = @ClaimID`);
        return;
      }

      if (CLOSED_ITEM_STATUSES.includes(claim.ItemStatus)) {
        throw new HttpError(409, 'Vật phẩm này đã được trao trả cho người khác.');
      }

      await newRequest()
        .input('ClaimID', sql.Int, claimId)
        .input('ReviewedBy', sql.Int, staffId)
        .query(`UPDATE Claims SET Status = 'APPROVED', ReviewedBy = @ReviewedBy, ReviewedAt = GETDATE(), RejectionReason = NULL WHERE ClaimID = @ClaimID`);

      await newRequest()
        .input('ItemID', sql.Int, claim.ItemID)
        .query(`UPDATE Items SET Status = 'RETURNED', ReturnedAt = GETDATE(), UpdatedAt = GETDATE() WHERE ItemID = @ItemID`);

      const returnMethod = claim.ItemStatus === 'FOUND'
        ? 'Người nhặt bàn giao trực tiếp cho chủ đồ'
        : 'Nhận trực tiếp tại văn phòng/kho';

      await newRequest()
        .input('ItemID', sql.Int, claim.ItemID)
        .input('ClaimID', sql.Int, claimId)
        .input('ReturnedToUserID', sql.Int, claim.UserID)
        .input('HandledByUserID', sql.Int, staffId)
        .input('ReturnMethod', sql.NVarChar(100), returnMethod)
        .input('Notes', sql.NVarChar(sql.MAX), ReturnNotes || 'Đã đối chiếu bằng chứng xác minh và bàn giao tài sản cho sinh viên')
        .query(`
          INSERT INTO Returns (ItemID, ClaimID, ReturnedToUserID, HandledByUserID, ReturnDate, ReturnMethod, Notes)
          VALUES (@ItemID, @ClaimID, @ReturnedToUserID, @HandledByUserID, GETDATE(), @ReturnMethod, @Notes)
        `);

      // Các yêu cầu khác cho cùng món đồ tự động bị từ chối.
      await newRequest()
        .input('ItemID', sql.Int, claim.ItemID)
        .input('ClaimID', sql.Int, claimId)
        .input('ReviewedBy', sql.Int, staffId)
        .query(`
          UPDATE Claims
          SET Status = 'REJECTED', ReviewedBy = @ReviewedBy, ReviewedAt = GETDATE(),
              RejectionReason = N'Vật phẩm đã được xác minh và trao trả cho người khác.'
          WHERE ItemID = @ItemID AND ClaimID <> @ClaimID AND Status IN ('PENDING', 'VERIFYING')
        `);

      await newRequest()
        .input('ItemID', sql.Int, claim.ItemID)
        .query(`UPDATE FoundReports SET Status = 'CLOSED' WHERE ItemID = @ItemID`);

      // Báo mất của chính chủ đã khớp với món đồ này -> đã tìm thấy; các gợi ý khác bị loại.
      await newRequest()
        .input('ItemID', sql.Int, claim.ItemID)
        .input('OwnerID', sql.Int, claim.UserID)
        .query(`
          UPDATE lr SET lr.Status = 'FOUND', lr.UpdatedAt = GETDATE()
          FROM LostReports lr
          INNER JOIN MatchSuggestions ms ON ms.LostReportID = lr.LostReportID
          WHERE ms.ItemID = @ItemID AND lr.UserID = @OwnerID AND lr.Status = 'APPROVED';

          UPDATE ms SET ms.Status = CASE WHEN lr.UserID = @OwnerID THEN 'CONFIRMED' ELSE 'REJECTED' END
          FROM MatchSuggestions ms
          INNER JOIN LostReports lr ON lr.LostReportID = ms.LostReportID
          WHERE ms.ItemID = @ItemID AND ms.Status = 'PENDING';
        `);
    });

    await addAuditLog('UPDATE_CLAIM_STATUS', 'Claims', claimId, staffId, `Xử lý yêu cầu nhận đồ -> ${Status}`);
    return res.json(await loadClaim(claimId));
  } catch (error) {
    if (error instanceof HttpError) return res.status(error.status).json({ message: error.message });
    return res.status(500).json({ message: 'Không thể cập nhật yêu cầu nhận đồ.', error: (error as Error).message });
  }
});

export default router;
