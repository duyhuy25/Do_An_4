import { Router, Request, Response } from 'express';
import { sql, config, addAuditLog, withTransaction } from '../config/db';
import { uploadImages, removeUploadedFiles } from '../middleware/uploadImages';
import { optionalAuth, requireAuth, requireStaff, isStaffRole } from '../middleware/optionalAuth';
import { notifyUser } from '../services/notifications';

const POST_TYPES = ['SELL', 'BUY', 'RENT', 'ROOMMATE', 'DELIVERY', 'SERVICES', 'HELP', 'FREE_GIVEAWAY'];
const POST_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'IN_PROGRESS', 'SOLD', 'EXPIRED', 'CLOSED'];
const HIDDEN_STATUSES = ['PENDING', 'REJECTED'];

const POST_DETAIL_SELECT = `
  SELECT cp.*, u.FullName AS UserName, cc.CategoryName, l.LocationName,
         au.FullName AS AssignedUserName, au.Phone AS AssignedUserPhone
  FROM ClassifiedPosts cp
  LEFT JOIN Users u ON cp.UserID = u.UserID
  LEFT JOIN ClassifiedCategories cc ON cp.ClassifiedCategoryID = cc.ClassifiedCategoryID
  LEFT JOIN Locations l ON cp.LocationID = l.LocationID
  LEFT JOIN Users au ON cp.AssignedToUserID = au.UserID
  WHERE cp.PostID = @PostID
`;

async function loadPost(postId: number) {
  const pool = await sql.connect(config);
  const result = await pool.request().input('PostID', sql.Int, postId).query(POST_DETAIL_SELECT);
  return result.recordset[0];
}

// Người ngoài không được thấy tin đang chờ duyệt hoặc đã bị từ chối.
const canViewPost = (post: { UserID: number; Status: string }, viewer?: { userId: number; roleId: number }) =>
  !HIDDEN_STATUSES.includes(post.Status) || isStaffRole(viewer?.roleId) || post.UserID === viewer?.userId;

const router = Router();

// ============================================================
// 1. DANH MỤC RAO VẶT (CLASSIFIED CATEGORIES)
// ============================================================

// GET /classified-categories: Lấy danh sách danh mục rao vặt
router.get('/classified-categories', async (_req: Request, res: Response) => {
  try {
    const pool = await sql.connect(config);
    const result = await pool.request().query(`
      SELECT ClassifiedCategoryID, CategoryName, Description, IsActive, CreatedAt
      FROM ClassifiedCategories
      WHERE IsActive = 1
      ORDER BY ClassifiedCategoryID ASC
    `);
    return res.json(result.recordset);
  } catch (error) {
    return res.status(500).json({ message: 'Không thể tải danh mục rao vặt.', error: (error as Error).message });
  }
});

// POST /classified-categories: Tạo danh mục rao vặt mới (Admin)
router.post('/classified-categories', requireStaff, async (req: Request, res: Response) => {
  const { CategoryName, Description } = req.body;
  if (!CategoryName || !CategoryName.trim()) {
    return res.status(400).json({ message: 'Tên danh mục rao vặt không được để trống.' });
  }

  try {
    const pool = await sql.connect(config);
    const insert = await pool.request()
      .input('CategoryName', sql.NVarChar(100), CategoryName.trim())
      .input('Description', sql.NVarChar(255), Description ? Description.trim() : null)
      .query(`
        INSERT INTO ClassifiedCategories (CategoryName, Description, IsActive, CreatedAt)
        OUTPUT INSERTED.ClassifiedCategoryID
        VALUES (@CategoryName, @Description, 1, SYSDATETIME())
      `);

    const newId = insert.recordset[0]?.ClassifiedCategoryID;
    await addAuditLog('CREATE_CLASSIFIED_CATEGORY', 'ClassifiedCategories', newId ?? null, req.authUser!.userId, `Thêm danh mục rao vặt: ${CategoryName}`);

    const result = await pool.request()
      .input('ClassifiedCategoryID', sql.Int, newId)
      .query(`SELECT * FROM ClassifiedCategories WHERE ClassifiedCategoryID = @ClassifiedCategoryID`);

    return res.status(201).json(result.recordset[0]);
  } catch (error) {
    return res.status(500).json({ message: 'Không thể tạo danh mục rao vặt.', error: (error as Error).message });
  }
});

// ============================================================
// 2. BÀI ĐĂNG RAO VẶT (CLASSIFIED POSTS)
// ============================================================

// GET /classified-posts: Lấy danh sách tin rao vặt (hỗ trợ lọc, tìm kiếm, phân quyền)
router.get('/classified-posts', optionalAuth, async (req: Request, res: Response) => {
  const { search, categoryId, locationId, postType, status, userId, assignedTo } = req.query;

  try {
    const pool = await sql.connect(config);

    // Tự động cập nhật các bài APPROVED mà quá hạn PostExpiryDate sang EXPIRED
    await pool.request().query(`
      UPDATE ClassifiedPosts
      SET Status = 'EXPIRED', UpdatedAt = SYSDATETIME()
      WHERE Status = 'APPROVED'
        AND PostExpiryDate IS NOT NULL
        AND PostExpiryDate < SYSDATETIME()
    `);

    let query = `
      SELECT cp.PostID, cp.UserID, u.FullName AS UserName, u.Phone AS UserPhone, u.StudentCode, u.ClassName,
             cp.ClassifiedCategoryID, cc.CategoryName,
             cp.LocationID, l.LocationName, l.Building,
             cp.Title, cp.Description, cp.Price, cp.PostType,
             cp.ContactPhone, cp.ContactZalo,
             cp.PostExpiryDate, cp.DeliveryDeadline,
             cp.AssignedToUserID, au.FullName AS AssignedUserName, au.Phone AS AssignedUserPhone,
             cp.AcceptedAt,
             cp.Status, cp.ApprovedBy, cp.ApprovedAt, cp.ViewCount,
             cp.CreatedAt, cp.UpdatedAt,
             img.ImageURL,
             (SELECT COUNT(*) FROM ClassifiedComments WHERE PostID = cp.PostID) AS CommentCount,
             (SELECT COUNT(*) FROM ClassifiedImages WHERE PostID = cp.PostID) AS ImageCount
      FROM ClassifiedPosts cp
      LEFT JOIN Users u ON cp.UserID = u.UserID
      LEFT JOIN ClassifiedCategories cc ON cp.ClassifiedCategoryID = cc.ClassifiedCategoryID
      LEFT JOIN Locations l ON cp.LocationID = l.LocationID
      LEFT JOIN Users au ON cp.AssignedToUserID = au.UserID
      OUTER APPLY (
        SELECT TOP 1 ImageURL
        FROM ClassifiedImages
        WHERE PostID = cp.PostID
        ORDER BY IsPrimary DESC, ImageID ASC
      ) img
      WHERE 1 = 1
    `;
    const request = pool.request();

    // Phân quyền xem tin:
    // Admin & Staff xem được tất cả (kể cả PENDING, REJECTED)
    // Người dùng bình thường chỉ xem được tin APPROVED, IN_PROGRESS, SOLD, EXPIRED, CLOSED
    // HOẶC tin do chính mình đăng (UserID = viewerUserId)
    const isAdminOrStaff = req.authUser?.roleId === 2 || req.authUser?.roleId === 3;
    if (!isAdminOrStaff) {
      if (req.authUser) {
        query += ` AND (cp.Status NOT IN ('PENDING', 'REJECTED') OR cp.UserID = @viewerUserId)`;
        request.input('viewerUserId', sql.Int, req.authUser.userId);
      } else {
        query += ` AND cp.Status NOT IN ('PENDING', 'REJECTED')`;
      }
    }

    if (search) {
      query += ` AND (
        LOWER(cp.Title) LIKE '%' + LOWER(@search) + '%' 
        OR LOWER(ISNULL(cp.Description, '')) LIKE '%' + LOWER(@search) + '%'
        OR LOWER(ISNULL(u.FullName, '')) LIKE '%' + LOWER(@search) + '%'
      )`;
      request.input('search', sql.NVarChar(200), search.toString().trim());
    }

    if (categoryId && categoryId !== 'ALL') {
      query += ` AND cp.ClassifiedCategoryID = @categoryId`;
      request.input('categoryId', sql.Int, Number(categoryId));
    }

    if (locationId && locationId !== 'ALL') {
      query += ` AND cp.LocationID = @locationId`;
      request.input('locationId', sql.Int, Number(locationId));
    }

    if (postType && postType !== 'ALL') {
      query += ` AND cp.PostType = @postType`;
      request.input('postType', sql.VarChar(30), postType.toString());
    }

    if (status && status !== 'ALL') {
      query += ` AND cp.Status = @status`;
      request.input('status', sql.VarChar(30), status.toString());
    }

    if (userId) {
      query += ` AND cp.UserID = @filterUserId`;
      request.input('filterUserId', sql.Int, Number(userId));
    }

    if (assignedTo) {
      query += ` AND cp.AssignedToUserID = @filterAssignedTo`;
      request.input('filterAssignedTo', sql.Int, Number(assignedTo));
    }

    query += ` ORDER BY cp.CreatedAt DESC`;

    const result = await request.query(query);
    return res.json(result.recordset);
  } catch (error) {
    return res.status(500).json({ message: 'Không thể tải tin rao vặt.', error: (error as Error).message });
  }
});

// GET /classified-posts/:id: Chi tiết bài đăng kèm tất cả ảnh và bình luận
router.get('/classified-posts/:id', optionalAuth, async (req: Request, res: Response) => {
  const { id } = req.params;

  try {
    const pool = await sql.connect(config);

    // Lấy thông tin bài đăng
    const postRes = await pool.request().input('PostID', sql.Int, Number(id)).query(`
      SELECT cp.PostID, cp.UserID, u.FullName AS UserName, u.Email AS UserEmail, u.Phone AS UserPhone, u.StudentCode, u.ClassName,
             cp.ClassifiedCategoryID, cc.CategoryName,
             cp.LocationID, l.LocationName, l.Building, l.Floor,
             cp.Title, cp.Description, cp.Price, cp.PostType,
             cp.ContactPhone, cp.ContactZalo,
             cp.PostExpiryDate, cp.DeliveryDeadline,
             cp.AssignedToUserID, au.FullName AS AssignedUserName, au.Phone AS AssignedUserPhone,
             cp.AcceptedAt,
             cp.Status, cp.ApprovedBy, cp.ApprovedAt, cp.ViewCount,
             cp.CreatedAt, cp.UpdatedAt
      FROM ClassifiedPosts cp
      LEFT JOIN Users u ON cp.UserID = u.UserID
      LEFT JOIN ClassifiedCategories cc ON cp.ClassifiedCategoryID = cc.ClassifiedCategoryID
      LEFT JOIN Locations l ON cp.LocationID = l.LocationID
      LEFT JOIN Users au ON cp.AssignedToUserID = au.UserID
      WHERE cp.PostID = @PostID
    `);

    if (postRes.recordset.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy bài đăng rao vặt.' });
    }

    const post = postRes.recordset[0];
    if (!canViewPost(post, req.authUser)) {
      return res.status(404).json({ message: 'Không tìm thấy bài đăng rao vặt.' });
    }

    // Tăng lượt xem (không tính lượt xem của chính người đăng)
    if (post.UserID !== req.authUser?.userId) {
      await pool.request().input('PostID', sql.Int, Number(id)).query(`UPDATE ClassifiedPosts SET ViewCount = ViewCount + 1 WHERE PostID = @PostID`);
      post.ViewCount += 1;
    }

    // Lấy tất cả ảnh của bài
    const imagesRes = await pool.request().input('PostID', sql.Int, Number(id)).query(`
      SELECT ImageID, PostID, ImageURL, IsPrimary, CreatedAt
      FROM ClassifiedImages
      WHERE PostID = @PostID
      ORDER BY IsPrimary DESC, ImageID ASC
    `);

    // Lấy tất cả bình luận
    const commentsRes = await pool.request().input('PostID', sql.Int, Number(id)).query(`
      SELECT c.CommentID, c.PostID, c.UserID, u.FullName AS UserName, u.StudentCode, c.CommentText, c.CreatedAt
      FROM ClassifiedComments c
      LEFT JOIN Users u ON c.UserID = u.UserID
      WHERE c.PostID = @PostID
      ORDER BY c.CreatedAt ASC
    `);

    return res.json({
      ...post,
      Images: imagesRes.recordset,
      Comments: commentsRes.recordset
    });
  } catch (error) {
    return res.status(500).json({ message: 'Không thể tải chi tiết bài rao vặt.', error: (error as Error).message });
  }
});

// POST /classified-posts: Tạo bài đăng rao vặt mới (kèm upload nhiều ảnh)
router.post('/classified-posts', requireAuth, uploadImages.array('images', 10), async (req: Request, res: Response) => {
  const {
    ClassifiedCategoryID,
    LocationID,
    Title,
    Description,
    Price,
    PostType,
    ContactPhone,
    ContactZalo,
    PostExpiryDate,
    DeliveryDeadline
  } = req.body;
  const files = req.files as Express.Multer.File[] | undefined;
  const userId = req.authUser!.userId;

  const priceVal = Price !== undefined && Price !== '' && Price !== null ? Number(Price) : null;
  const now = Date.now();

  let validationError = '';
  if (!ClassifiedCategoryID || !Title?.trim()) validationError = 'Vui lòng cung cấp đầy đủ thông tin: Danh mục và Tiêu đề bài viết.';
  else if (!POST_TYPES.includes(PostType)) validationError = 'Loại tin đăng không hợp lệ.';
  else if (priceVal !== null && (Number.isNaN(priceVal) || priceVal < 0)) validationError = 'Giá tiền không hợp lệ.';
  else if (PostExpiryDate && new Date(PostExpiryDate).getTime() <= now) validationError = 'Hạn hiển thị bài phải ở tương lai.';
  else if (DeliveryDeadline && new Date(DeliveryDeadline).getTime() <= now) validationError = 'Hạn hoàn thành phải ở tương lai.';

  if (validationError) {
    removeUploadedFiles(files);
    return res.status(400).json({ message: validationError });
  }

  try {
    const postId = await withTransaction(async (newRequest) => {
      const insert = await newRequest()
        .input('UserID', sql.Int, userId)
        .input('ClassifiedCategoryID', sql.Int, Number(ClassifiedCategoryID))
        .input('LocationID', sql.Int, LocationID ? Number(LocationID) : null)
        .input('Title', sql.NVarChar(200), Title.trim())
        .input('Description', sql.NVarChar(sql.MAX), Description ? Description.trim() : '')
        .input('Price', sql.Decimal(12, 2), priceVal)
        .input('PostType', sql.VarChar(30), PostType)
        .input('ContactPhone', sql.VarChar(15), ContactPhone ? ContactPhone.trim() : null)
        .input('ContactZalo', sql.VarChar(50), ContactZalo ? ContactZalo.trim() : null)
        .input('PostExpiryDate', sql.DateTime2, PostExpiryDate ? new Date(PostExpiryDate) : null)
        .input('DeliveryDeadline', sql.DateTime2, DeliveryDeadline ? new Date(DeliveryDeadline) : null)
        .query(`
          INSERT INTO ClassifiedPosts (
            UserID, ClassifiedCategoryID, LocationID, Title, Description,
            Price, PostType, ContactPhone, ContactZalo,
            PostExpiryDate, DeliveryDeadline, AssignedToUserID, AcceptedAt,
            Status, ApprovedBy, ApprovedAt, ViewCount, CreatedAt
          )
          OUTPUT INSERTED.PostID
          VALUES (
            @UserID, @ClassifiedCategoryID, @LocationID, @Title, @Description,
            @Price, @PostType, @ContactPhone, @ContactZalo,
            @PostExpiryDate, @DeliveryDeadline, NULL, NULL,
            'PENDING', NULL, NULL, 0, SYSDATETIME()
          )
        `);

      const newId: number = insert.recordset[0].PostID;
      for (const [index, file] of (files || []).entries()) {
        await newRequest()
          .input('PostID', sql.Int, newId)
          .input('ImageURL', sql.VarChar(500), `/uploads/${file.filename}`)
          .input('IsPrimary', sql.Bit, index === 0 ? 1 : 0)
          .query(`INSERT INTO ClassifiedImages (PostID, ImageURL, IsPrimary, CreatedAt) VALUES (@PostID, @ImageURL, @IsPrimary, SYSDATETIME())`);
      }
      return newId;
    });

    await addAuditLog('CREATE_CLASSIFIED_POST', 'ClassifiedPosts', postId, userId, `Đăng tin rao vặt: [${PostType}] ${Title}`);
    return res.status(201).json(await loadPost(postId));
  } catch (error) {
    removeUploadedFiles(files);
    return res.status(500).json({ message: 'Không thể tạo bài đăng rao vặt.', error: (error as Error).message });
  }
});

// PUT /classified-posts/:id/status
// - Admin/Staff: duyệt, từ chối hoặc đổi sang bất kỳ trạng thái hợp lệ nào.
// - Người đăng: chỉ được đánh dấu SOLD / CLOSED khi bài đang APPROVED hoặc IN_PROGRESS.
router.put('/classified-posts/:id/status', requireAuth, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const { Status } = req.body;
  const viewer = req.authUser!;
  const isStaff = isStaffRole(viewer.roleId);

  if (!POST_STATUSES.includes(Status)) {
    return res.status(400).json({ message: `Trạng thái '${Status}' không hợp lệ.` });
  }

  try {
    const pool = await sql.connect(config);
    const postCheck = await pool.request().input('PostID', sql.Int, id).query(`SELECT PostID, UserID, Status, Title, AssignedToUserID FROM ClassifiedPosts WHERE PostID = @PostID`);
    const post = postCheck.recordset[0];
    if (!post) {
      return res.status(404).json({ message: 'Không tìm thấy bài đăng rao vặt.' });
    }

    if (!isStaff) {
      if (post.UserID !== viewer.userId) {
        return res.status(403).json({ message: 'Bạn không có quyền thay đổi bài đăng này.' });
      }
      if (!['SOLD', 'CLOSED'].includes(Status) || !['APPROVED', 'IN_PROGRESS'].includes(post.Status)) {
        return res.status(400).json({ message: 'Bạn chỉ có thể đóng hoặc đánh dấu hoàn tất bài đang hiển thị.' });
      }
    } else if (['APPROVED', 'REJECTED'].includes(Status) && post.Status !== 'PENDING') {
      return res.status(409).json({ message: 'Bài đăng này đã được duyệt hoặc từ chối trước đó.' });
    }

    const isReview = isStaff && ['APPROVED', 'REJECTED'].includes(Status);
    await pool.request()
      .input('PostID', sql.Int, id)
      .input('Status', sql.VarChar(30), Status)
      .input('ApprovedBy', sql.Int, isReview ? viewer.userId : null)
      .query(`
        UPDATE ClassifiedPosts
        SET Status = @Status,
            ApprovedBy = ISNULL(@ApprovedBy, ApprovedBy),
            ApprovedAt = CASE WHEN @ApprovedBy IS NOT NULL THEN SYSDATETIME() ELSE ApprovedAt END,
            UpdatedAt = SYSDATETIME()
        WHERE PostID = @PostID
      `);

    await addAuditLog('UPDATE_CLASSIFIED_STATUS', 'ClassifiedPosts', id, viewer.userId, `Cập nhật trạng thái rao vặt: ${Status}`);
    if (['SOLD', 'CLOSED'].includes(Status) && post.Status === 'IN_PROGRESS' && post.AssignedToUserID && post.AssignedToUserID !== viewer.userId) {
      await notifyUser({
        userId: post.AssignedToUserID,
        title: 'Đơn bạn nhận đã hoàn thành',
        message: `Đơn "${post.Title}" đã được đánh dấu hoàn thành.`,
        type: 'CLASSIFIED_COMPLETED',
        relatedId: id
      });
    }
    return res.json(await loadPost(id));
  } catch (error) {
    return res.status(500).json({ message: 'Không thể cập nhật trạng thái tin rao vặt.', error: (error as Error).message });
  }
});

// PUT /classified-posts/:id/assign: Sinh viên nhận việc / nhận hỗ trợ giao dịch
router.put('/classified-posts/:id/assign', requireAuth, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const userId = req.authUser!.userId;

  try {
    const pool = await sql.connect(config);
    // Kiểm tra và cập nhật trong cùng một câu lệnh để hai người không thể cùng nhận một bài.
    const update = await pool.request()
      .input('PostID', sql.Int, id)
      .input('UserID', sql.Int, userId)
      .query(`
        UPDATE ClassifiedPosts
        SET AssignedToUserID = @UserID, AcceptedAt = SYSDATETIME(), Status = 'IN_PROGRESS', UpdatedAt = SYSDATETIME()
        WHERE PostID = @PostID
          AND Status = 'APPROVED'
          AND AssignedToUserID IS NULL
          AND UserID <> @UserID
          AND (PostExpiryDate IS NULL OR PostExpiryDate > SYSDATETIME())
      `);

    if (update.rowsAffected[0] === 0) {
      const postCheck = await pool.request().input('PostID', sql.Int, id).query(`SELECT UserID, Status, AssignedToUserID, PostExpiryDate FROM ClassifiedPosts WHERE PostID = @PostID`);
      const post = postCheck.recordset[0];
      let message = 'Bài đăng này hiện không thể nhận.';
      if (!post) message = 'Không tìm thấy bài đăng rao vặt.';
      else if (post.UserID === userId) message = 'Bạn là người đăng bài, không thể tự nhận việc của chính mình.';
      else if (post.AssignedToUserID) message = 'Bài này đã có sinh viên khác nhận hỗ trợ.';
      else if (post.Status !== 'APPROVED') message = 'Bài đăng chưa được duyệt hoặc đã kết thúc.';
      else if (post.PostExpiryDate && new Date(post.PostExpiryDate) <= new Date()) message = 'Bài đăng đã hết hạn.';
      return res.status(post ? 409 : 404).json({ message });
    }

    await addAuditLog('ASSIGN_CLASSIFIED_POST', 'ClassifiedPosts', id, userId, `Sinh viên nhận việc/giao dịch cho bài #${id}`);
    const assigned = await loadPost(id);
    await notifyUser({
      userId: assigned.UserID,
      title: 'Có người nhận việc của bạn',
      message: `${assigned.AssignedUserName}${assigned.AssignedUserPhone ? ` (SĐT ${assigned.AssignedUserPhone})` : ''} đã nhận đơn "${assigned.Title}". Hãy liên hệ để trao đổi.`,
      type: 'CLASSIFIED_ASSIGNED',
      relatedId: id
    });
    return res.json(assigned);
  } catch (error) {
    return res.status(500).json({ message: 'Không thể nhận việc/giao dịch.', error: (error as Error).message });
  }
});

// PUT /classified-posts/:id/cancel-assign: Hủy nhận việc (người nhận, người đăng hoặc Admin/Staff)
router.put('/classified-posts/:id/cancel-assign', requireAuth, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const viewer = req.authUser!;

  try {
    const pool = await sql.connect(config);
    const postCheck = await pool.request().input('PostID', sql.Int, id).query(`SELECT cp.UserID, cp.Status, cp.AssignedToUserID, cp.Title, au.FullName AS AssignedUserName FROM ClassifiedPosts cp LEFT JOIN Users au ON au.UserID = cp.AssignedToUserID WHERE cp.PostID = @PostID`);
    const post = postCheck.recordset[0];
    if (!post) {
      return res.status(404).json({ message: 'Không tìm thấy bài đăng rao vặt.' });
    }
    if (post.AssignedToUserID !== viewer.userId && post.UserID !== viewer.userId && !isStaffRole(viewer.roleId)) {
      return res.status(403).json({ message: 'Bạn không có quyền hủy nhận việc của bài này.' });
    }
    if (post.Status !== 'IN_PROGRESS' || !post.AssignedToUserID) {
      return res.status(409).json({ message: 'Bài đăng này hiện không có ai nhận việc.' });
    }

    // Nếu bài đã quá hạn hiển thị thì chuyển sang EXPIRED thay vì mở lại.
    await pool.request()
      .input('PostID', sql.Int, id)
      .query(`
        UPDATE ClassifiedPosts
        SET AssignedToUserID = NULL,
            AcceptedAt = NULL,
            Status = CASE WHEN PostExpiryDate IS NOT NULL AND PostExpiryDate < SYSDATETIME() THEN 'EXPIRED' ELSE 'APPROVED' END,
            UpdatedAt = SYSDATETIME()
        WHERE PostID = @PostID
      `);

    await addAuditLog('CANCEL_ASSIGN_CLASSIFIED', 'ClassifiedPosts', id, viewer.userId, `Hủy nhận việc cho bài #${id}`);
    // Báo cho những người liên quan, trừ người vừa bấm hủy.
    if (viewer.userId !== post.UserID) {
      await notifyUser({
        userId: post.UserID,
        title: 'Người nhận việc đã hủy',
        message: `${post.AssignedUserName} không còn nhận đơn "${post.Title}".`,
        type: 'CLASSIFIED_ASSIGN_CANCELLED',
        relatedId: id
      });
    }
    if (viewer.userId !== post.AssignedToUserID) {
      await notifyUser({
        userId: post.AssignedToUserID,
        title: 'Bạn không còn nhận đơn này',
        message: `Việc nhận đơn "${post.Title}" của bạn đã bị hủy.`,
        type: 'CLASSIFIED_ASSIGN_CANCELLED',
        relatedId: id
      });
    }
    return res.json({ message: 'Đã hủy nhận việc thành công.' });
  } catch (error) {
    return res.status(500).json({ message: 'Không thể hủy nhận việc.', error: (error as Error).message });
  }
});

// ============================================================
// 3. BÌNH LUẬN RAO VẶT (CLASSIFIED COMMENTS)
// ============================================================

// POST /classified-posts/:id/comments: Đăng bình luận vào bài rao vặt
router.post('/classified-posts/:id/comments', requireAuth, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const { CommentText } = req.body;
  const viewer = req.authUser!;

  if (!CommentText || !CommentText.trim()) {
    return res.status(400).json({ message: 'Nội dung bình luận không được để trống.' });
  }

  try {
    const pool = await sql.connect(config);
    const postCheck = await pool.request().input('PostID', sql.Int, id).query(`SELECT PostID, UserID, Status FROM ClassifiedPosts WHERE PostID = @PostID`);
    const post = postCheck.recordset[0];
    if (!post || !canViewPost(post, viewer)) {
      return res.status(404).json({ message: 'Không tìm thấy bài đăng rao vặt.' });
    }

    const insert = await pool.request()
      .input('PostID', sql.Int, id)
      .input('UserID', sql.Int, viewer.userId)
      .input('CommentText', sql.NVarChar(sql.MAX), CommentText.trim())
      .query(`
        INSERT INTO ClassifiedComments (PostID, UserID, CommentText, CreatedAt)
        OUTPUT INSERTED.CommentID
        VALUES (@PostID, @UserID, @CommentText, SYSDATETIME())
      `);

    const result = await pool.request().input('CommentID', sql.Int, insert.recordset[0].CommentID).query(`
      SELECT c.CommentID, c.PostID, c.UserID, u.FullName AS UserName, u.StudentCode, c.CommentText, c.CreatedAt
      FROM ClassifiedComments c
      LEFT JOIN Users u ON c.UserID = u.UserID
      WHERE c.CommentID = @CommentID
    `);
    return res.status(201).json(result.recordset[0]);
  } catch (error) {
    return res.status(500).json({ message: 'Không thể gửi bình luận.', error: (error as Error).message });
  }
});

// DELETE /classified-posts/:id/comments/:commentId: Xóa bình luận (người viết, người đăng bài hoặc Admin/Staff)
router.delete('/classified-posts/:id/comments/:commentId', requireAuth, async (req: Request, res: Response) => {
  const postId = Number(req.params.id);
  const commentId = Number(req.params.commentId);
  const viewer = req.authUser!;

  try {
    const pool = await sql.connect(config);
    const commentCheck = await pool.request()
      .input('CommentID', sql.Int, commentId)
      .input('PostID', sql.Int, postId)
      .query(`
        SELECT c.UserID AS CommentAuthorID, cp.UserID AS PostAuthorID
        FROM ClassifiedComments c
        INNER JOIN ClassifiedPosts cp ON cp.PostID = c.PostID
        WHERE c.CommentID = @CommentID AND c.PostID = @PostID
      `);
    const comment = commentCheck.recordset[0];
    if (!comment) {
      return res.status(404).json({ message: 'Không tìm thấy bình luận.' });
    }
    if (comment.CommentAuthorID !== viewer.userId && comment.PostAuthorID !== viewer.userId && !isStaffRole(viewer.roleId)) {
      return res.status(403).json({ message: 'Bạn không có quyền xóa bình luận này.' });
    }

    await pool.request().input('CommentID', sql.Int, commentId).query(`DELETE FROM ClassifiedComments WHERE CommentID = @CommentID`);
    return res.json({ message: 'Đã xóa bình luận thành công.' });
  } catch (error) {
    return res.status(500).json({ message: 'Không thể xóa bình luận.', error: (error as Error).message });
  }
});

// ============================================================
// 4. BÁO CÁO VI PHẠM TIN RAO VẶT (REPORTS)
// ============================================================

// POST /classified-posts/:id/report: Báo cáo bài rao vặt vi phạm
router.post('/classified-posts/:id/report', requireAuth, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const { Reason } = req.body;
  const reporterId = req.authUser!.userId;

  if (!Reason || !Reason.trim()) {
    return res.status(400).json({ message: 'Vui lòng cung cấp lý do báo cáo vi phạm.' });
  }

  try {
    const pool = await sql.connect(config);
    const postCheck = await pool.request().input('PostID', sql.Int, id).query(`SELECT PostID, UserID, Status FROM ClassifiedPosts WHERE PostID = @PostID`);
    const post = postCheck.recordset[0];
    if (!post || !canViewPost(post, req.authUser)) {
      return res.status(404).json({ message: 'Không tìm thấy bài đăng rao vặt.' });
    }
    if (post.UserID === reporterId) {
      return res.status(400).json({ message: 'Bạn không thể báo cáo bài đăng của chính mình.' });
    }

    const duplicate = await pool.request()
      .input('PostID', sql.Int, id)
      .input('ReportedByUserID', sql.Int, reporterId)
      .query(`SELECT TOP 1 ReportID FROM Reports WHERE PostID = @PostID AND ReportedByUserID = @ReportedByUserID AND Status IN ('PENDING', 'PROCESSING')`);
    if (duplicate.recordset.length > 0) {
      return res.status(409).json({ message: 'Bạn đã báo cáo bài này và đang chờ ban quản trị xử lý.' });
    }

    const insert = await pool.request()
      .input('ReportedByUserID', sql.Int, reporterId)
      .input('TargetUserID', sql.Int, post.UserID)
      .input('PostID', sql.Int, id)
      .input('Reason', sql.NVarChar(sql.MAX), Reason.trim())
      .query(`
        INSERT INTO Reports (ReportedByUserID, TargetUserID, PostID, Reason, Status, CreatedAt)
        OUTPUT INSERTED.ReportID
        VALUES (@ReportedByUserID, @TargetUserID, @PostID, @Reason, 'PENDING', SYSDATETIME())
      `);

    const reportId = insert.recordset[0].ReportID;
    await addAuditLog('REPORT_CLASSIFIED_POST', 'Reports', reportId, reporterId, `Báo cáo vi phạm bài rao vặt #${id}: ${Reason}`);
    return res.status(201).json({ message: 'Đã gửi báo cáo vi phạm thành công tới ban quản trị.', ReportID: reportId });
  } catch (error) {
    return res.status(500).json({ message: 'Không thể gửi báo cáo vi phạm.', error: (error as Error).message });
  }
});


// DELETE /classified-categories/:id: Xóa mềm danh mục rao vặt
router.delete('/classified-categories/:id', requireStaff, async (req: Request, res: Response) => {
  try {
    const pool = await sql.connect(config);
    await pool.request().input('ClassifiedCategoryID', sql.Int, Number(req.params.id)).query('UPDATE ClassifiedCategories SET IsActive = 0 WHERE ClassifiedCategoryID = @ClassifiedCategoryID');
    await addAuditLog('DELETE_CLASSIFIED_CATEGORY', 'ClassifiedCategories', Number(req.params.id), req.authUser!.userId, 'Xóa danh mục rao vặt');
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ message: 'Lỗi', error: (error as Error).message });
  }
});

export default router;
