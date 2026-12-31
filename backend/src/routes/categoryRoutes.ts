import { Request, Response } from 'express';
import { sql, config, addAuditLog } from '../config/db';
import { requireStaff } from '../middleware/optionalAuth';
import { STORED_ITEM_COUNT } from '../services/storage';
import { createRouter, readText, sendError } from '../utils/http';

const router = createRouter();

// GET /categories: trả về danh sách danh mục đang kích hoạt
router.get('/categories', async (req: Request, res: Response) => {
  try {
    const pool = await sql.connect(config);
    const result = await pool.request().query(`SELECT * FROM Categories WHERE IsActive = 1 ORDER BY CategoryID`);
    return res.json(result.recordset);
  } catch (error) {
    return sendError(res, error, 'Không thể tải danh mục.');
  }
});

// POST /categories: tạo danh mục mới (admin)
router.post('/categories', requireStaff, async (req: Request, res: Response) => {
  const CategoryName = readText(req.body.CategoryName, 'Tên danh mục', 100, true);
  const Description = readText(req.body.Description, 'Mô tả', 255);

  try {
    const pool = await sql.connect(config);
    // Danh mục từng bị xóa thì bật lại thay vì báo trùng tên.
    const restored = await pool.request().input('CategoryName', sql.NVarChar(100), CategoryName).query(`
      UPDATE Categories SET IsActive = 1 OUTPUT INSERTED.* WHERE CategoryName = @CategoryName AND IsActive = 0
    `);
    if (restored.recordset.length > 0) {
      await addAuditLog('RESTORE_CATEGORY', 'Categories', restored.recordset[0].CategoryID, req.authUser!.userId, `Bật lại danh mục: ${CategoryName}`);
      return res.status(201).json(restored.recordset[0]);
    }

    const insert = await pool.request()
      .input('CategoryName', sql.NVarChar(100), CategoryName)
      .input('Description', sql.NVarChar(255), Description)
      .query(`INSERT INTO Categories (CategoryName, Description, IsActive, CreatedAt)
              OUTPUT INSERTED.CategoryID
              VALUES (@CategoryName, @Description, 1, GETDATE())`);

    const categoryId = insert.recordset[0]?.CategoryID;
    await addAuditLog('CREATE_CATEGORY', 'Categories', categoryId ?? null, req.authUser!.userId, `Tạo danh mục mới: ${CategoryName}`);

    const result = await pool.request().input('CategoryID', sql.Int, categoryId).query(`SELECT * FROM Categories WHERE CategoryID = @CategoryID`);
    return res.status(201).json(result.recordset[0]);
  } catch (error) {
    return sendError(res, error, 'Không thể tạo danh mục.');
  }
});

// GET /locations: trả về danh sách địa điểm trong trường
router.get('/locations', async (req: Request, res: Response) => {
  try {
    const pool = await sql.connect(config);
    const result = await pool.request().query(`SELECT * FROM Locations WHERE IsActive = 1 ORDER BY LocationID`);
    return res.json(result.recordset);
  } catch (error) {
    return sendError(res, error, 'Không thể tải địa điểm.');
  }
});

// POST /locations: tạo địa điểm mới (admin)
router.post('/locations', requireStaff, async (req: Request, res: Response) => {
  const LocationName = readText(req.body.LocationName, 'Tên địa điểm', 150, true);
  const Building = readText(req.body.Building, 'Tòa nhà', 100);
  const Floor = readText(req.body.Floor, 'Tầng', 50);

  try {
    const pool = await sql.connect(config);
    const insert = await pool.request()
      .input('LocationName', sql.NVarChar(150), LocationName)
      .input('Building', sql.NVarChar(100), Building)
      .input('Floor', sql.NVarChar(50), Floor)
      .query(`INSERT INTO Locations (LocationName, Description, Building, Floor, IsActive, CreatedAt)
              OUTPUT INSERTED.LocationID
              VALUES (@LocationName, NULL, @Building, @Floor, 1, GETDATE())`);

    const locationId = insert.recordset[0]?.LocationID;
    await addAuditLog('CREATE_LOCATION', 'Locations', locationId ?? null, req.authUser!.userId, `Thêm địa điểm mới: ${LocationName}`);

    const result = await pool.request().input('LocationID', sql.Int, locationId).query(`SELECT * FROM Locations WHERE LocationID = @LocationID`);
    return res.status(201).json(result.recordset[0]);
  } catch (error) {
    return sendError(res, error, 'Không thể tạo địa điểm.');
  }
});

// GET /storage-locations: trả về danh sách kho/lưu trữ và người phụ trách
router.get('/storage-locations', async (req: Request, res: Response) => {
  try {
    const pool = await sql.connect(config);
    const result = await pool.request().query(`
      SELECT s.StorageLocationID, s.StorageName, s.LocationDescription, s.Capacity, s.ResponsibleUserID, s.IsActive, s.CreatedAt,
             (${STORED_ITEM_COUNT}) AS CurrentQuantity, u.FullName AS ResponsibleName
      FROM StorageLocations s
      LEFT JOIN Users u ON s.ResponsibleUserID = u.UserID
      WHERE s.IsActive = 1
      ORDER BY s.StorageLocationID
    `);
    return res.json(result.recordset);
  } catch (error) {
    return sendError(res, error, 'Không thể tải kho đồ.');
  }
});


// DELETE /categories/:id: Xóa mềm danh mục
router.delete('/categories/:id', requireStaff, async (req: Request, res: Response) => {
  try {
    const pool = await sql.connect(config);
    const update = await pool.request().input('CategoryID', sql.Int, Number(req.params.id)).query('UPDATE Categories SET IsActive = 0 WHERE CategoryID = @CategoryID AND IsActive = 1');
    if (update.rowsAffected[0] === 0) return res.status(404).json({ message: 'Không tìm thấy danh mục.' });
    await addAuditLog('DELETE_CATEGORY', 'Categories', Number(req.params.id), req.authUser!.userId, 'Xóa danh mục');
    res.json({ success: true });
  } catch (error) {
    return sendError(res, error, 'Lỗi');
  }
});


// DELETE /locations/:id: Xóa địa điểm
router.delete('/locations/:id', requireStaff, async (req: Request, res: Response) => {
  try {
    const pool = await sql.connect(config);
    const update = await pool.request().input('LocationID', sql.Int, Number(req.params.id)).query('UPDATE Locations SET IsActive = 0 WHERE LocationID = @LocationID AND IsActive = 1');
    if (update.rowsAffected[0] === 0) return res.status(404).json({ message: 'Không tìm thấy địa điểm.' });
    await addAuditLog('DELETE_LOCATION', 'Locations', Number(req.params.id), req.authUser!.userId, 'Xóa địa điểm');
    res.json({ success: true });
  } catch (error) {
    return sendError(res, error, 'Lỗi');
  }
});

export default router;
