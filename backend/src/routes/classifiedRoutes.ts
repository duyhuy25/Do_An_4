import { Request, Response } from 'express';
import { sql, config, addAuditLog, withTransaction } from '../config/db';
import { uploadImages, removeUploadedFiles, removeStoredImages } from '../middleware/uploadImages';
import { optionalAuth, requireAuth, requireStaff, isStaffRole } from '../middleware/optionalAuth';
import { notifyUser } from '../services/notifications';
import { HttpError, assertActive, createRouter, readFutureDate, readId, readMoney, readPhone, readRequiredId, readText, sendError } from '../utils/http';

const POST_TYPES = ['SELL', 'BUY', 'RENT', 'ROOMMATE', 'DELIVERY', 'SERVICES', 'HELP', 'FREE_GIVEAWAY'];
// Trạng thái mới => các trạng thái được phép chuyển từ đó.
// IN_PROGRESS chỉ có khi sinh viên nhận việc, nên không đặt tay được.
const POST_TRANSITIONS: Record<string, string[]> = {
  APPROVED: ['PENDING'],
  REJECTED: ['PENDING'],
  SOLD: ['APPROVED', 'IN_PROGRESS'],
  CLOSED: ['APPROVED', 'IN_PROGRESS'],
  EXPIRED: ['APPROVED'],
  // Người đăng hiện lại bài mình đã ẩn: phải qua duyệt lại, vì bài cũng có thể do nhân viên đóng.
  PENDING: ['CLOSED']
};
// Chỉ người đăng, người nhận việc và nhân viên còn xem được: tin chưa duyệt, đã ẩn hoặc đã kết thúc.
const HIDDEN_STATUSES = ['PENDING', 'REJECTED', 'SOLD', 'CLOSED', 'EXPIRED'];
const HIDDEN_STATUSES_SQL = HIDDEN_STATUSES.map((s) => `'${s}'`).join(', ');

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

const canViewPost = (post: { UserID: number; Status: string; AssignedToUserID?: number | null }, viewer?: { userId: number; roleId: number }) =>
  !HIDDEN_STATUSES.includes(post.Status) || isStaffRole(viewer?.roleId)
  || (!!viewer && (post.UserID === viewer.userId || post.AssignedToUserID === viewer.userId));

// Khách chưa đăng nhập không thấy cách liên hệ. SĐT người nhận chỉ dành cho hai bên giao dịch và nhân viên.
function hidePrivateContact(post: any, viewer?: { userId: number; roleId: number }) {
  if (!viewer) {
    post.UserPhone = null;
    post.ContactPhone = null;
    post.ContactZalo = null;
  }
  const isParty = !!viewer && (post.UserID === viewer.userId || post.AssignedToUserID === viewer.userId);
  if (!isParty && !isStaffRole(viewer?.roleId)) post.AssignedUserPhone = null;
}

const router = createRouter();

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
    return sendError(res, error, 'Không thể tải danh mục rao vặt.');
  }
});

// POST /classified-categories: Tạo danh mục rao vặt mới (Admin)
router.post('/classified-categories', requireStaff, async (req: Request, res: Response) => {
  const CategoryName = readText(req.body.CategoryName, 'Tên danh mục rao vặt', 100, true);
  const Description = readText(req.body.Description, 'Mô tả', 255);

  try {
    const pool = await sql.connect(config);
    // Danh mục từng bị xóa thì bật lại thay vì báo trùng tên.
    const restored = await pool.request().input('CategoryName', sql.NVarChar(100), CategoryName).query(`
      UPDATE ClassifiedCategories SET IsActive = 1 OUTPUT INSERTED.* WHERE CategoryName = @CategoryName AND IsActive = 0
    `);
    if (restored.recordset.length > 0) {
      await addAuditLog('RESTORE_CLASSIFIED_CATEGORY', 'ClassifiedCategories', restored.recordset[0].ClassifiedCategoryID, req.authUser!.userId, `Bật lại danh mục rao vặt: ${CategoryName}`);
      return res.status(201).json(restored.recordset[0]);
    }

    const insert = await pool.request()
      .input('CategoryName', sql.NVarChar(100), CategoryName)
      .input('Description', sql.NVarChar(255), Description || null)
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
    return sendError(res, error, 'Không thể tạo danh mục rao vặt.');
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

    // Tự động chuyển bài APPROVED đã quá hạn hiển thị hoặc hạn hoàn thành sang EXPIRED
    await pool.request().query(`
      UPDATE ClassifiedPosts
      SET Status = 'EXPIRED', UpdatedAt = SYSDATETIME()
      WHERE Status = 'APPROVED'
        AND (PostExpiryDate < SYSDATETIME() OR DeliveryDeadline < SYSDATETIME())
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
    // Người dùng bình thường chỉ xem được tin đang mở hoặc đang thực hiện,
    // cùng mọi tin do chính mình đăng hoặc đã nhận
    const isAdminOrStaff = req.authUser?.roleId === 2 || req.authUser?.roleId === 3;
    if (!isAdminOrStaff) {
      if (req.authUser) {
        query += ` AND (cp.Status NOT IN (${HIDDEN_STATUSES_SQL}) OR cp.UserID = @viewerUserId OR cp.AssignedToUserID = @viewerUserId)`;
        request.input('viewerUserId', sql.Int, req.authUser.userId);
      } else {
        query += ` AND cp.Status NOT IN (${HIDDEN_STATUSES_SQL})`;
      }
    }

    if (search) {
      query += ` AND (
        LOWER(cp.Title) LIKE '%' + LOWER(@search) + '%' 
        OR LOWER(ISNULL(cp.Description, '')) LIKE '%' + LOWER(@search) + '%'
        OR LOWER(ISNULL(u.FullName, '')) LIKE '%' + LOWER(@search) + '%'
      )`;
      request.input('search', sql.NVarChar(200), search.toString().trim().slice(0, 200));
    }

    if (categoryId && categoryId !== 'ALL') {
      query += ` AND cp.ClassifiedCategoryID = @categoryId`;
      request.input('categoryId', sql.Int, readId(categoryId, 'Danh mục'));
    }

    if (locationId && locationId !== 'ALL') {
      query += ` AND cp.LocationID = @locationId`;
      request.input('locationId', sql.Int, readId(locationId, 'Địa điểm'));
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
      request.input('filterUserId', sql.Int, readId(userId, 'Người đăng'));
    }

    if (assignedTo) {
      query += ` AND cp.AssignedToUserID = @filterAssignedTo`;
      request.input('filterAssignedTo', sql.Int, readId(assignedTo, 'Người nhận'));
    }

    query += ` ORDER BY cp.CreatedAt DESC`;

    const result = await request.query(query);
    for (const post of result.recordset) hidePrivateContact(post, req.authUser);
    return res.json(result.recordset);
  } catch (error) {
    return sendError(res, error, 'Không thể tải tin rao vặt.');
  }
});

// GET /classified-posts/:id: Chi tiết bài đăng kèm tất cả ảnh và bình luận
router.get('/classified-posts/:id', optionalAuth, async (req: Request, res: Response) => {
  const { id } = req.params;

  try {
    const pool = await sql.connect(config);

    // Lấy thông tin bài đăng
    const postRes = await pool.request().input('PostID', sql.Int, Number(id)).query(`
      SELECT cp.PostID, cp.UserID, u.FullName AS UserName, u.Phone AS UserPhone, u.StudentCode, u.ClassName,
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

    hidePrivateContact(post, req.authUser);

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
    return sendError(res, error, 'Không thể tải chi tiết bài rao vặt.');
  }
});

// POST /classified-posts: Tạo bài đăng rao vặt mới (kèm upload nhiều ảnh)
router.post('/classified-posts', requireAuth, uploadImages.array('images', 10), async (req: Request, res: Response) => {
  const files = req.files as Express.Multer.File[] | undefined;
  const userId = req.authUser!.userId;
  const PostType = req.body.PostType;
  if (!POST_TYPES.includes(PostType)) throw new HttpError(400, 'Loại tin đăng không hợp lệ.');

  const categoryId = readRequiredId(req.body.ClassifiedCategoryID, 'Danh mục');
  const locationId = readId(req.body.LocationID, 'Địa điểm');
  const title = readText(req.body.Title, 'Tiêu đề', 200, true);
  const description = readText(req.body.Description, 'Mô tả', 5000);
  const price = readMoney(req.body.Price, 'Giá tiền');
  const contactPhone = readPhone(req.body.ContactPhone, 'Số điện thoại liên hệ');
  const contactZalo = readText(req.body.ContactZalo, 'Zalo liên hệ', 50);
  const postExpiryDate = readFutureDate(req.body.PostExpiryDate, 'Hạn hiển thị bài');
  const deliveryDeadline = readFutureDate(req.body.DeliveryDeadline, 'Hạn hoàn thành');

  try {
    const postId = await withTransaction(async (newRequest) => {
      await assertActive(newRequest, 'ClassifiedCategories', categoryId);
      await assertActive(newRequest, 'Locations', locationId);
      const insert = await newRequest()
        .input('UserID', sql.Int, userId)
        .input('ClassifiedCategoryID', sql.Int, categoryId)
        .input('LocationID', sql.Int, locationId)
        .input('Title', sql.NVarChar(200), title)
        .input('Description', sql.NVarChar(sql.MAX), description)
        .input('Price', sql.Decimal(12, 2), price)
        .input('PostType', sql.VarChar(30), PostType)
        .input('ContactPhone', sql.VarChar(15), contactPhone || null)
        .input('ContactZalo', sql.VarChar(50), contactZalo || null)
        .input('PostExpiryDate', sql.DateTime2, postExpiryDate)
        .input('DeliveryDeadline', sql.DateTime2, deliveryDeadline)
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

    await addAuditLog('CREATE_CLASSIFIED_POST', 'ClassifiedPosts', postId, userId, `Đăng tin rao vặt: [${PostType}] ${title}`);
    return res.status(201).json(await loadPost(postId));
  } catch (error) {
    removeUploadedFiles(files);
    return sendError(res, error, 'Không thể tạo bài đăng rao vặt.');
  }
});

// PUT /classified-posts/:id/status
// - Admin/Staff: duyệt hoặc từ chối bài đang chờ, đóng bài đang hiển thị.
// - Người đăng: chỉ được đánh dấu SOLD / CLOSED khi bài đang APPROVED hoặc IN_PROGRESS.
router.put('/classified-posts/:id/status', requireAuth, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const { Status } = req.body;
  const viewer = req.authUser!;
  const isStaff = isStaffRole(viewer.roleId);

  const allowedFrom = POST_TRANSITIONS[Status];
  if (!allowedFrom) {
    return res.status(400).json({ message: `Trạng thái '${Status}' không hợp lệ.` });
  }

  try {
    const isReview = ['APPROVED', 'REJECTED'].includes(Status);
    const post = await withTransaction(async (newRequest) => {
      const current = (await newRequest().input('PostID', sql.Int, id).query(`
        SELECT PostID, UserID, Status, Title, AssignedToUserID,
               CASE WHEN PostExpiryDate <= SYSDATETIME() OR DeliveryDeadline <= SYSDATETIME() THEN 1 ELSE 0 END AS IsOverdue
        FROM ClassifiedPosts WITH (UPDLOCK)
        WHERE PostID = @PostID
      `)).recordset[0];
      if (!current || !canViewPost(current, viewer)) throw new HttpError(404, 'Không tìm thấy bài đăng rao vặt.');
      if (!isStaff) {
        if (current.UserID !== viewer.userId) throw new HttpError(403, 'Bạn không có quyền thay đổi bài đăng này.');
        if (!['SOLD', 'CLOSED', 'PENDING'].includes(Status)) throw new HttpError(403, 'Bạn chỉ có thể đóng hoặc đánh dấu hoàn tất bài của mình.');
      }
      const isAuthor = current.UserID === viewer.userId;
      if (Status === 'PENDING') {
        if (!isAuthor) throw new HttpError(403, 'Chỉ người đăng mới được hiện lại bài.');
        if (current.Status !== 'CLOSED' || current.AssignedToUserID) throw new HttpError(409, 'Chỉ bài đã ẩn mới có thể hiện lại.');
        if (current.IsOverdue) throw new HttpError(409, 'Bài đã quá hạn nên không thể hiện lại. Hãy tạo bài mới.');
      }
      // Người đăng được rút bài đang chờ duyệt; nhân viên thì dùng "Từ chối".
      const withdrawsPending = Status === 'CLOSED' && current.Status === 'PENDING' && isAuthor;
      if (!allowedFrom.includes(current.Status) && !withdrawsPending) {
        throw new HttpError(409, isReview ? 'Bài đăng này đã được duyệt hoặc từ chối trước đó.' : 'Chỉ bài đang hiển thị hoặc đang giao dịch mới có thể kết thúc.');
      }
      if (Status === 'APPROVED' && current.IsOverdue) {
        throw new HttpError(409, 'Bài đã quá hạn hiển thị hoặc hạn hoàn thành nên không thể duyệt. Hãy từ chối để người đăng tạo bài mới.');
      }

      await newRequest()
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
      return current;
    });

    // Người đăng được báo khi nhân viên xử lý bài của họ.
    if (post.UserID !== viewer.userId) {
      const outcome = Status === 'APPROVED' ? ['Bài đăng đã được duyệt', 'đã được duyệt và đang hiển thị công khai.']
        : Status === 'REJECTED' ? ['Bài đăng bị từ chối', 'không được duyệt. Bạn có thể tạo bài mới với thông tin phù hợp hơn.']
          : Status === 'SOLD' ? ['Bài đăng đã hoàn thành', 'đã được ban quản trị đánh dấu hoàn thành.']
            : ['Bài đăng đã được đóng', 'đã được ban quản trị đóng lại.'];
      await notifyUser({
        userId: post.UserID,
        title: outcome[0],
        message: `Bài "${post.Title}" ${outcome[1]}`,
        type: `CLASSIFIED_${isReview ? Status : Status === 'SOLD' ? 'COMPLETED' : 'CLOSED'}`,
        relatedId: id
      });
    }
    await addAuditLog('UPDATE_CLASSIFIED_STATUS', 'ClassifiedPosts', id, viewer.userId, `Cập nhật trạng thái rao vặt: ${Status}`);
    if (['SOLD', 'CLOSED'].includes(Status) && post.Status === 'IN_PROGRESS' && post.AssignedToUserID && post.AssignedToUserID !== viewer.userId) {
      // Nhân viên đóng bài là gỡ đơn, không phải hoàn thành.
      const takenDown = Status === 'CLOSED' && post.UserID !== viewer.userId;
      await notifyUser({
        userId: post.AssignedToUserID,
        title: takenDown ? 'Đơn bạn nhận đã bị đóng' : 'Đơn bạn nhận đã hoàn thành',
        message: takenDown
          ? `Đơn "${post.Title}" đã bị ban quản trị đóng lại. Bạn không cần thực hiện nữa.`
          : `Đơn "${post.Title}" đã được đánh dấu hoàn thành.`,
        type: takenDown ? 'CLASSIFIED_CLOSED' : 'CLASSIFIED_COMPLETED',
        relatedId: id
      });
    }
    return res.json(await loadPost(id));
  } catch (error) {
    return sendError(res, error, 'Không thể cập nhật trạng thái tin rao vặt.');
  }
});

// DELETE /classified-posts/:id: người đăng xóa hẳn bài của mình (kèm ảnh và bình luận)
router.delete('/classified-posts/:id', requireAuth, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const viewer = req.authUser!;

  try {
    const { title, images } = await withTransaction(async (newRequest) => {
      const post = (await newRequest().input('PostID', sql.Int, id).query(`
        SELECT PostID, UserID, Status, Title, AssignedToUserID,
               (SELECT COUNT(*) FROM Reports r WHERE r.PostID = cp.PostID AND r.Status IN ('PENDING', 'PROCESSING')) AS OpenReports
        FROM ClassifiedPosts cp WITH (UPDLOCK)
        WHERE PostID = @PostID
      `)).recordset[0];
      if (!post || !canViewPost(post, viewer)) throw new HttpError(404, 'Không tìm thấy bài đăng rao vặt.');
      if (post.UserID !== viewer.userId) throw new HttpError(403, 'Chỉ người đăng mới được xóa bài.');
      if (post.Status === 'IN_PROGRESS') {
        throw new HttpError(409, 'Đang có người nhận việc này. Hãy hủy người nhận hoặc đánh dấu hoàn thành trước.');
      }
      if (post.AssignedToUserID) {
        throw new HttpError(409, 'Đơn đã giao dịch xong được giữ lại làm lịch sử cho cả hai bên. Người ngoài không còn thấy đơn này.');
      }
      if (post.OpenReports > 0) {
        throw new HttpError(409, 'Bài đang có báo cáo vi phạm chờ xử lý nên chưa thể xóa. Bạn có thể ẩn bài.');
      }

      const stored = await newRequest().input('PostID', sql.Int, id).query('SELECT ImageURL FROM ClassifiedImages WHERE PostID = @PostID');
      // Báo cáo đã xử lý được giữ lại; ảnh và bình luận tự xóa theo bài.
      await newRequest().input('PostID', sql.Int, id).query(`
        UPDATE Reports SET PostID = NULL WHERE PostID = @PostID;
        DELETE FROM ClassifiedPosts WHERE PostID = @PostID;
      `);
      return { title: post.Title as string, images: stored.recordset.map((row) => row.ImageURL as string) };
    });

    removeStoredImages(images);
    await addAuditLog('DELETE_CLASSIFIED_POST', 'ClassifiedPosts', id, viewer.userId, `Người đăng xóa bài rao vặt #${id}: ${title}`);
    return res.json({ message: 'Đã xóa bài đăng.' });
  } catch (error) {
    return sendError(res, error, 'Không thể xóa bài đăng.');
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
          AND (DeliveryDeadline IS NULL OR DeliveryDeadline > SYSDATETIME())
      `);

    if (update.rowsAffected[0] === 0) {
      const postCheck = await pool.request().input('PostID', sql.Int, id).query(`SELECT UserID, Status, AssignedToUserID, PostExpiryDate, DeliveryDeadline FROM ClassifiedPosts WHERE PostID = @PostID`);
      const post = postCheck.recordset[0];
      let message = 'Bài đăng này hiện không thể nhận.';
      if (!post) message = 'Không tìm thấy bài đăng rao vặt.';
      else if (post.UserID === userId) message = 'Bạn là người đăng bài, không thể tự nhận việc của chính mình.';
      else if (post.AssignedToUserID) message = 'Bài này đã có sinh viên khác nhận hỗ trợ.';
      else if (post.Status !== 'APPROVED') message = 'Bài đăng chưa được duyệt hoặc đã kết thúc.';
      else if (post.PostExpiryDate && new Date(post.PostExpiryDate) <= new Date()) message = 'Bài đăng đã hết hạn.';
      else if (post.DeliveryDeadline && new Date(post.DeliveryDeadline) <= new Date()) message = 'Đơn này đã quá hạn hoàn thành nên không thể nhận.';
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
    return sendError(res, error, 'Không thể nhận việc/giao dịch.');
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

    // Nếu bài đã quá hạn thì chuyển sang EXPIRED thay vì mở lại.
    const update = await pool.request()
      .input('PostID', sql.Int, id)
      .input('AssigneeID', sql.Int, post.AssignedToUserID)
      .query(`
        UPDATE ClassifiedPosts
        SET AssignedToUserID = NULL,
            AcceptedAt = NULL,
            Status = CASE WHEN PostExpiryDate < SYSDATETIME() OR DeliveryDeadline < SYSDATETIME() THEN 'EXPIRED' ELSE 'APPROVED' END,
            UpdatedAt = SYSDATETIME()
        WHERE PostID = @PostID AND Status = 'IN_PROGRESS' AND AssignedToUserID = @AssigneeID
      `);
    if (update.rowsAffected[0] === 0) {
      return res.status(409).json({ message: 'Đơn vừa được thay đổi bởi người khác. Vui lòng tải lại trang.' });
    }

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
    return sendError(res, error, 'Không thể hủy nhận việc.');
  }
});

// ============================================================
// 3. BÌNH LUẬN RAO VẶT (CLASSIFIED COMMENTS)
// ============================================================

// POST /classified-posts/:id/comments: Đăng bình luận vào bài rao vặt
router.post('/classified-posts/:id/comments', requireAuth, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const viewer = req.authUser!;
  const commentText = readText(req.body.CommentText, 'Nội dung bình luận', 1000, true);

  try {
    const pool = await sql.connect(config);
    const postCheck = await pool.request().input('PostID', sql.Int, id).query(`SELECT PostID, UserID, Status, Title, AssignedToUserID FROM ClassifiedPosts WHERE PostID = @PostID`);
    const post = postCheck.recordset[0];
    if (!post || !canViewPost(post, viewer)) {
      return res.status(404).json({ message: 'Không tìm thấy bài đăng rao vặt.' });
    }

    const insert = await pool.request()
      .input('PostID', sql.Int, id)
      .input('UserID', sql.Int, viewer.userId)
      .input('CommentText', sql.NVarChar(sql.MAX), commentText)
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
    const comment = result.recordset[0];
    if (post.UserID !== viewer.userId) {
      await notifyUser({
        userId: post.UserID,
        title: 'Bình luận mới',
        message: `${comment.UserName} đã bình luận trong bài "${post.Title}": ${commentText.slice(0, 100)}`,
        type: 'CLASSIFIED_COMMENT',
        relatedId: id
      });
    }
    return res.status(201).json(comment);
  } catch (error) {
    return sendError(res, error, 'Không thể gửi bình luận.');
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
    return sendError(res, error, 'Không thể xóa bình luận.');
  }
});

// ============================================================
// 4. BÁO CÁO VI PHẠM TIN RAO VẶT (REPORTS)
// ============================================================

// POST /classified-posts/:id/report: Báo cáo bài rao vặt vi phạm
router.post('/classified-posts/:id/report', requireAuth, async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const reporterId = req.authUser!.userId;
  const Reason = readText(req.body.Reason, 'Lý do báo cáo', 2000, true);

  try {
    const pool = await sql.connect(config);
    const postCheck = await pool.request().input('PostID', sql.Int, id).query(`SELECT PostID, UserID, Status, AssignedToUserID FROM ClassifiedPosts WHERE PostID = @PostID`);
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
      .input('Reason', sql.NVarChar(sql.MAX), Reason)
      .query(`
        INSERT INTO Reports (ReportedByUserID, TargetUserID, PostID, Reason, Status, CreatedAt)
        OUTPUT INSERTED.ReportID
        VALUES (@ReportedByUserID, @TargetUserID, @PostID, @Reason, 'PENDING', SYSDATETIME())
      `);

    const reportId = insert.recordset[0].ReportID;
    await addAuditLog('REPORT_CLASSIFIED_POST', 'Reports', reportId, reporterId, `Báo cáo vi phạm bài rao vặt #${id}: ${Reason}`);
    return res.status(201).json({ message: 'Đã gửi báo cáo vi phạm thành công tới ban quản trị.', ReportID: reportId });
  } catch (error) {
    return sendError(res, error, 'Không thể gửi báo cáo vi phạm.');
  }
});


// DELETE /classified-categories/:id: Xóa mềm danh mục rao vặt
router.delete('/classified-categories/:id', requireStaff, async (req: Request, res: Response) => {
  try {
    const pool = await sql.connect(config);
    const update = await pool.request().input('ClassifiedCategoryID', sql.Int, Number(req.params.id)).query('UPDATE ClassifiedCategories SET IsActive = 0 WHERE ClassifiedCategoryID = @ClassifiedCategoryID AND IsActive = 1');
    if (update.rowsAffected[0] === 0) return res.status(404).json({ message: 'Không tìm thấy danh mục rao vặt.' });
    await addAuditLog('DELETE_CLASSIFIED_CATEGORY', 'ClassifiedCategories', Number(req.params.id), req.authUser!.userId, 'Xóa danh mục rao vặt');
    res.json({ success: true });
  } catch (error) {
    return sendError(res, error, 'Lỗi');
  }
});

export default router;
