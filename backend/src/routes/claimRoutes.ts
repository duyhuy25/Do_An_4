import { Request, Response } from 'express';
import { sql, config, addAuditLog, withTransaction } from '../config/db';
import { requireAuth, requireStaff, isStaffRole } from '../middleware/optionalAuth';
import { notifyUser } from '../services/notifications';
import { HttpError, createRouter, readRequiredId, readText, sendError } from '../utils/http';

const router = createRouter();

const CLAIM_SELECT = `
  SELECT c.ClaimID, c.ItemID, i.ItemName, i.TrackingCode, i.Status AS ItemStatus,
         i.StorageLocationID, s.StorageName,
         c.UserID, u.FullName AS UserName, u.Email AS UserEmail,
         u.Phone AS UserPhone, c.ClaimReason, c.OwnershipEvidence, c.Status,
         c.SubmittedAt, c.ReviewedBy, c.ReviewedAt, c.RejectionReason,
         ret.ReturnDate, ret.ReturnMethod, ret.Notes AS ReturnNotes,
         fr.FoundByUserID, f.FullName AS FinderName, f.Phone AS FinderPhone,
         CAST(CASE WHEN c.Status = 'APPROVED' AND ret.ReturnID IS NULL THEN 1 ELSE 0 END AS BIT) AS AwaitingHandover
  FROM Claims c
  INNER JOIN Items i ON c.ItemID = i.ItemID
  LEFT JOIN StorageLocations s ON i.StorageLocationID = s.StorageLocationID
  INNER JOIN Users u ON c.UserID = u.UserID
  LEFT JOIN Returns ret ON c.ClaimID = ret.ClaimID
  LEFT JOIN FoundReports fr ON fr.ItemID = i.ItemID
  LEFT JOIN Users f ON f.UserID = fr.FoundByUserID
`;

const CLOSED_ITEM_STATUSES = ['RETURNED', 'CLAIMED', 'EXPIRED', 'DISPOSED'];

// Đã duyệt nhưng chưa có biên bản trao trả: người nhặt còn giữ đồ, đang chờ chủ đồ xác nhận đã nhận.
const AWAITING_HANDOVER = `c.Status = 'APPROVED' AND NOT EXISTS (SELECT 1 FROM Returns r WHERE r.ClaimID = c.ClaimID)`;

type NewRequest = () => sql.Request;

// Khóa yêu cầu và món đồ để hai thao tác cùng lúc (duyệt, xác nhận, hủy) không chồng lên nhau.
async function lockClaim(newRequest: NewRequest, claimId: number) {
  const result = await newRequest().input('ClaimID', sql.Int, claimId).query(`
    SELECT c.ClaimID, c.ItemID, c.UserID, c.Status, c.ReviewedBy, i.Status AS ItemStatus, i.ItemName, s.StorageName,
           CASE WHEN ${AWAITING_HANDOVER} THEN 1 ELSE 0 END AS AwaitingHandover,
           (SELECT COUNT(*) FROM Claims c WHERE c.ItemID = i.ItemID AND c.ClaimID <> @ClaimID AND ${AWAITING_HANDOVER}) AS OtherAwaiting,
           fr.FoundByUserID, f.FullName AS FinderName, f.Phone AS FinderPhone, owner.FullName AS OwnerName, owner.Phone AS OwnerPhone
    FROM Claims c WITH (UPDLOCK, ROWLOCK)
    INNER JOIN Items i WITH (UPDLOCK, ROWLOCK) ON i.ItemID = c.ItemID
    INNER JOIN Users owner ON owner.UserID = c.UserID
    LEFT JOIN StorageLocations s ON s.StorageLocationID = i.StorageLocationID
    LEFT JOIN FoundReports fr ON fr.ItemID = i.ItemID
    LEFT JOIN Users f ON f.UserID = fr.FoundByUserID
    WHERE c.ClaimID = @ClaimID
  `);
  const claim = result.recordset[0];
  if (!claim) throw new HttpError(404, 'Không tìm thấy yêu cầu nhận đồ.');
  return claim;
}

// Ghi biên bản trao trả và đóng mọi thứ liên quan đến món đồ. Trả về các yêu cầu khác bị loại.
async function finalizeReturn(newRequest: NewRequest, claim: any, handledBy: number, notes: string) {
  const claimId = claim.ClaimID;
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
    .input('HandledByUserID', sql.Int, handledBy)
    .input('ReturnMethod', sql.NVarChar(100), returnMethod)
    .input('Notes', sql.NVarChar(sql.MAX), notes)
    .query(`
      INSERT INTO Returns (ItemID, ClaimID, ReturnedToUserID, HandledByUserID, ReturnDate, ReturnMethod, Notes)
      VALUES (@ItemID, @ClaimID, @ReturnedToUserID, @HandledByUserID, GETDATE(), @ReturnMethod, @Notes)
    `);

  // Các yêu cầu khác cho cùng món đồ tự động bị từ chối.
  const others = await newRequest()
    .input('ItemID', sql.Int, claim.ItemID)
    .input('ClaimID', sql.Int, claimId)
    .input('ReviewedBy', sql.Int, handledBy)
    .query(`
      UPDATE Claims
      SET Status = 'REJECTED', ReviewedBy = @ReviewedBy, ReviewedAt = GETDATE(),
          RejectionReason = N'Vật phẩm đã được xác minh và trao trả cho người khác.'
      OUTPUT INSERTED.ClaimID, INSERTED.UserID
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
  return others.recordset as { ClaimID: number; UserID: number }[];
}

async function notifyRejectedClaims(itemName: string, rejected: { ClaimID: number; UserID: number }[]) {
  for (const other of rejected) {
    await notifyUser({
      userId: other.UserID,
      title: 'Yêu cầu nhận đồ bị từ chối',
      message: `"${itemName}" đã được xác minh và trao trả cho người khác.`,
      type: 'CLAIM_REJECTED',
      relatedId: other.ClaimID
    });
  }
}

async function loadClaim(claimId: number) {
  const pool = await sql.connect(config);
  const result = await pool.request().input('ClaimID', sql.Int, claimId).query(`${CLAIM_SELECT} WHERE c.ClaimID = @ClaimID`);
  return result.recordset[0];
}

// Báo người nhặt đừng giao đồ nữa; tin của họ tiếp tục hiển thị như trước.
async function notifyHandoverStopped(claim: any, reason: string) {
  if (!claim.FoundByUserID || claim.ItemStatus !== 'FOUND') return;
  await notifyUser({
    userId: claim.FoundByUserID,
    title: 'Dừng bàn giao đồ',
    message: `Đừng giao "${claim.ItemName}" cho ${claim.OwnerName}: ${reason}. Hãy giữ đồ và chờ người nhận khác.`,
    type: 'ITEM_HANDOVER',
    relatedId: claim.ItemID
  });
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
    return sendError(res, error, 'Không thể tải yêu cầu nhận đồ.');
  }
});

// POST /claims: tạo yêu cầu nhận đồ (người dùng gửi bằng chứng)
router.post('/claims', requireAuth, async (req: Request, res: Response) => {
  const userId = req.authUser!.userId;
  const itemId = readRequiredId(req.body.ItemID, 'Vật phẩm');
  const reason = readText(req.body.ClaimReason, 'Lý do', 2000);
  const evidence = readText(req.body.OwnershipEvidence, 'Bằng chứng sở hữu', 4000);
  if (!evidence && !reason) {
    return res.status(400).json({ message: 'Vui lòng mô tả bằng chứng chứng minh bạn là chủ sở hữu.' });
  }

  try {
    const { claimId, item } = await withTransaction(async (newRequest) => {
      // Khóa món đồ để bấm gửi hai lần liền nhau không tạo ra hai yêu cầu.
      const found = (await newRequest().input('ItemID', sql.Int, itemId).query(`
        SELECT i.ItemID, i.ItemName, i.Status, fr.FoundByUserID, fr.Status AS FoundReportStatus
        FROM Items i WITH (UPDLOCK, HOLDLOCK)
        LEFT JOIN FoundReports fr ON fr.ItemID = i.ItemID
        WHERE i.ItemID = @ItemID
      `)).recordset[0];

      if (!found || (['PENDING', 'REJECTED'].includes(found.FoundReportStatus) && found.FoundByUserID !== userId)) {
        throw new HttpError(404, 'Không tìm thấy vật phẩm.');
      }
      if (found.FoundByUserID === userId) {
        throw new HttpError(400, 'Bạn là người nhặt được món đồ này nên không thể gửi yêu cầu nhận lại.');
      }
      if (CLOSED_ITEM_STATUSES.includes(found.Status) || (found.Status === 'FOUND' && found.FoundReportStatus === 'CLOSED')) {
        throw new HttpError(409, 'Vật phẩm này đã được trao trả hoặc không còn nhận yêu cầu.');
      }

      const duplicate = await newRequest()
        .input('ItemID', sql.Int, itemId)
        .input('UserID', sql.Int, userId)
        .query(`SELECT TOP 1 c.ClaimID FROM Claims c WHERE c.ItemID = @ItemID AND c.UserID = @UserID AND (c.Status IN ('PENDING', 'VERIFYING') OR (${AWAITING_HANDOVER}))`);
      if (duplicate.recordset.length > 0) {
        throw new HttpError(409, 'Bạn đã có yêu cầu nhận món đồ này đang chờ xử lý hoặc chờ bàn giao.');
      }

      const insert = await newRequest()
        .input('ItemID', sql.Int, itemId)
        .input('UserID', sql.Int, userId)
        .input('ClaimReason', sql.NVarChar(sql.MAX), reason)
        .input('OwnershipEvidence', sql.NVarChar(sql.MAX), evidence)
        .query(`INSERT INTO Claims (ItemID, UserID, ClaimReason, OwnershipEvidence, Status, SubmittedAt)
                OUTPUT INSERTED.ClaimID
                VALUES (@ItemID, @UserID, @ClaimReason, @OwnershipEvidence, 'PENDING', GETDATE())`);
      return { claimId: insert.recordset[0].ClaimID as number, item: found };
    });

    await addAuditLog('CREATE_CLAIM', 'Claims', claimId, userId, `Yêu cầu nhận đồ: ${item.ItemName}`);
    // Người nhặt đang tự giữ đồ thì cần biết đã có người nhận là chủ.
    if (item.Status === 'FOUND' && item.FoundByUserID) {
      await notifyUser({
        userId: item.FoundByUserID,
        title: 'Có người yêu cầu nhận đồ bạn nhặt',
        message: `Có người gửi yêu cầu nhận "${item.ItemName}". Hãy giữ đồ và chờ nhân viên xác minh.`,
        type: 'ITEM_CLAIM_CREATED',
        relatedId: itemId
      });
    }
    return res.status(201).json(await loadClaim(claimId));
  } catch (error) {
    return sendError(res, error, 'Không thể tạo yêu cầu nhận đồ.');
  }
});

// PUT /claims/:id/cancel: người gửi tự hủy yêu cầu đang chờ, hoặc đã duyệt mà gặp người nhặt mới biết không phải đồ của mình
router.put('/claims/:id/cancel', requireAuth, async (req: Request, res: Response) => {
  const claimId = Number(req.params.id);
  const userId = req.authUser!.userId;

  try {
    const claim = await withTransaction(async (newRequest) => {
      const claim = await lockClaim(newRequest, claimId);
      if (claim.UserID !== userId || !(['PENDING', 'VERIFYING'].includes(claim.Status) || claim.AwaitingHandover)) {
        throw new HttpError(409, 'Chỉ người gửi mới được hủy, và yêu cầu phải đang chờ xử lý hoặc chờ bàn giao.');
      }
      await newRequest().input('ClaimID', sql.Int, claimId)
        .input('Reason', sql.NVarChar(sql.MAX), claim.AwaitingHandover ? 'Người gửi báo không nhận món đồ này.' : null)
        .query(`UPDATE Claims SET Status = 'CANCELLED', RejectionReason = @Reason WHERE ClaimID = @ClaimID`);
      return claim;
    });
    if (claim.AwaitingHandover) await notifyHandoverStopped(claim, 'người đó báo không nhận món đồ này');
    await addAuditLog('CANCEL_CLAIM', 'Claims', claimId, userId, `Người gửi hủy yêu cầu nhận đồ #${claimId}`);
    return res.json(await loadClaim(claimId));
  } catch (error) {
    return sendError(res, error, 'Không thể hủy yêu cầu nhận đồ.');
  }
});

// PUT /claims/:id/confirm-received: chủ đồ xác nhận đã nhận từ người nhặt; nhân viên xác nhận thay khi chủ đồ quên
router.put('/claims/:id/confirm-received', requireAuth, async (req: Request, res: Response) => {
  const claimId = Number(req.params.id);
  const userId = req.authUser!.userId;

  try {
    const { claim, rejected, byOwner } = await withTransaction(async (newRequest) => {
      const claim = await lockClaim(newRequest, claimId);
      const byOwner = claim.UserID === userId;
      if (!byOwner && !isStaffRole(req.authUser!.roleId)) {
        throw new HttpError(403, 'Chỉ chủ đồ hoặc nhân viên mới được xác nhận đã nhận đồ.');
      }
      if (!claim.AwaitingHandover || CLOSED_ITEM_STATUSES.includes(claim.ItemStatus)) {
        throw new HttpError(409, 'Yêu cầu này không còn chờ xác nhận đã nhận đồ.');
      }
      const rejected = await finalizeReturn(
        newRequest,
        claim,
        byOwner ? claim.ReviewedBy ?? userId : userId,
        byOwner ? 'Chủ đồ xác nhận đã nhận được đồ' : 'Nhân viên xác nhận thay chủ đồ'
      );
      return { claim, rejected, byOwner };
    });

    if (claim.FoundByUserID && claim.FoundByUserID !== userId) {
      await notifyUser({
        userId: claim.FoundByUserID,
        title: 'Đồ bạn nhặt đã về với chủ',
        message: byOwner
          ? `${claim.OwnerName} xác nhận đã nhận được "${claim.ItemName}". Cảm ơn bạn!`
          : `Nhân viên xác nhận "${claim.ItemName}" đã được trao trả cho ${claim.OwnerName}. Cảm ơn bạn!`,
        type: 'ITEM_RETURNED',
        relatedId: claim.ItemID
      });
    }
    if (!byOwner) {
      await notifyUser({
        userId: claim.UserID,
        title: 'Đã ghi nhận bạn nhận được đồ',
        message: `Nhân viên xác nhận bạn đã nhận "${claim.ItemName}". Nếu chưa nhận được, hãy liên hệ nhân viên ngay.`,
        type: 'CLAIM_COMPLETED',
        relatedId: claimId
      });
    }
    await notifyRejectedClaims(claim.ItemName, rejected);

    await addAuditLog('CONFIRM_RECEIVED', 'Claims', claimId, userId, `${byOwner ? 'Chủ đồ' : 'Nhân viên'} xác nhận đã nhận đồ, yêu cầu #${claimId}`);
    return res.json(await loadClaim(claimId));
  } catch (error) {
    return sendError(res, error, 'Không thể xác nhận đã nhận đồ.');
  }
});

// PUT /claims/:id/status: Admin/Staff xử lý yêu cầu nhận đồ (duyệt & trao trả / từ chối)
router.put('/claims/:id/status', requireStaff, async (req: Request, res: Response) => {
  const claimId = Number(req.params.id);
  const { Status } = req.body;
  const rejectionReason = readText(req.body.RejectionReason, 'Lý do từ chối', 2000);
  const returnNotes = readText(req.body.ReturnNotes, 'Ghi chú trao trả', 2000);
  const staffId = req.authUser!.userId;

  if (!['APPROVED', 'REJECTED'].includes(Status)) {
    return res.status(400).json({ message: 'Trạng thái chỉ được là APPROVED hoặc REJECTED.' });
  }

  try {
    const { claim, rejected } = await withTransaction(async (newRequest) => {
      const claim = await lockClaim(newRequest, claimId);
      // Đang chờ bàn giao thì vẫn được hủy duyệt (hai bên không gặp được, duyệt nhầm người...).
      if (!['PENDING', 'VERIFYING'].includes(claim.Status) && !(Status === 'REJECTED' && claim.AwaitingHandover)) {
        throw new HttpError(409, 'Yêu cầu này đã được xử lý trước đó.');
      }

      if (claim.UserID === staffId) {
        throw new HttpError(403, 'Bạn không thể tự xử lý yêu cầu nhận đồ của chính mình. Hãy nhờ nhân viên khác.');
      }

      if (Status === 'REJECTED') {
        await newRequest()
          .input('ClaimID', sql.Int, claimId)
          .input('ReviewedBy', sql.Int, staffId)
          .input('RejectionReason', sql.NVarChar(sql.MAX), rejectionReason || 'Bằng chứng chưa đủ để xác minh quyền sở hữu.')
          .query(`UPDATE Claims SET Status = 'REJECTED', ReviewedBy = @ReviewedBy, ReviewedAt = GETDATE(), RejectionReason = @RejectionReason WHERE ClaimID = @ClaimID`);
        return { claim, rejected: [] };
      }

      if (claim.OtherAwaiting > 0) {
        throw new HttpError(409, 'Món đồ này đang chờ bàn giao cho người khác. Hãy hủy duyệt yêu cầu đó trước.');
      }
      if (CLOSED_ITEM_STATUSES.includes(claim.ItemStatus)) {
        throw new HttpError(409, 'Vật phẩm này đã được trao trả cho người khác.');
      }

      await newRequest()
        .input('ClaimID', sql.Int, claimId)
        .input('ReviewedBy', sql.Int, staffId)
        .query(`UPDATE Claims SET Status = 'APPROVED', ReviewedBy = @ReviewedBy, ReviewedAt = GETDATE(), RejectionReason = NULL WHERE ClaimID = @ClaimID`);

      // Người nhặt còn giữ đồ: hai bên chưa gặp nhau nên chưa ghi trao trả, chờ chủ đồ xác nhận.
      // Các yêu cầu khác vẫn giữ nguyên, phòng khi lần bàn giao này không thành.
      if (claim.ItemStatus === 'FOUND' && claim.FoundByUserID) return { claim, rejected: [] };

      const rejected = await finalizeReturn(newRequest, claim, staffId, returnNotes || 'Đã đối chiếu bằng chứng xác minh và bàn giao tài sản cho sinh viên');
      return { claim, rejected };
    });

    const heldByFinder = claim.ItemStatus === 'FOUND' && claim.FoundByUserID;
    if (Status === 'APPROVED') {
      await notifyUser({
        userId: claim.UserID,
        title: 'Yêu cầu nhận đồ đã được duyệt',
        message: heldByFinder
          ? `Yêu cầu nhận "${claim.ItemName}" đã được duyệt. Hãy liên hệ người nhặt ${claim.FinderName}${claim.FinderPhone ? ` (SĐT ${claim.FinderPhone})` : ''} để nhận đồ, rồi bấm "Đã nhận được đồ" trong mục Yêu Cầu Nhận Đồ.`
          : `Yêu cầu nhận "${claim.ItemName}" đã được duyệt. Nơi nhận: ${claim.StorageName || 'văn phòng/kho'}.`,
        type: 'CLAIM_APPROVED',
        relatedId: claimId
      });
      if (claim.FoundByUserID && claim.FoundByUserID !== staffId) {
        await notifyUser({
          userId: claim.FoundByUserID,
          title: heldByFinder ? 'Đã xác minh được chủ của món đồ' : 'Đồ bạn nhặt đã về với chủ',
          message: heldByFinder
            ? `Chủ của "${claim.ItemName}" là ${claim.OwnerName}${claim.OwnerPhone ? ` (SĐT ${claim.OwnerPhone})` : ''}. Hãy bàn giao đồ cho đúng người này và nhắc họ bấm "Đã nhận được đồ".`
            : `"${claim.ItemName}" đã được trao trả cho chủ. Cảm ơn bạn!`,
          type: heldByFinder ? 'ITEM_HANDOVER' : 'ITEM_RETURNED',
          relatedId: claim.ItemID
        });
      }
    } else {
      await notifyUser({
        userId: claim.UserID,
        title: 'Yêu cầu nhận đồ bị từ chối',
        message: `Yêu cầu nhận "${claim.ItemName}" bị từ chối. Lý do: ${rejectionReason || 'Bằng chứng chưa đủ để xác minh quyền sở hữu.'}`,
        type: 'CLAIM_REJECTED',
        relatedId: claimId
      });
      if (claim.AwaitingHandover) await notifyHandoverStopped(claim, 'nhân viên đã hủy duyệt');
    }
    await notifyRejectedClaims(claim.ItemName, rejected);

    await addAuditLog('UPDATE_CLAIM_STATUS', 'Claims', claimId, staffId, `Xử lý yêu cầu nhận đồ -> ${Status}`);
    return res.json(await loadClaim(claimId));
  } catch (error) {
    return sendError(res, error, 'Không thể cập nhật yêu cầu nhận đồ.');
  }
});

export default router;
