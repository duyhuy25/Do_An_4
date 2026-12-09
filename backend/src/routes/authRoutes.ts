import { Router, Request, Response } from 'express';
import { sql, config, addAuditLog } from '../config/db';
import { User } from '../types';
import { createAccessToken } from '../middleware/optionalAuth';
import { hashPassword, verifyPassword } from '../utils/password';

const router = Router();

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 6;

const USER_SELECT = `
  SELECT u.UserID, u.RoleID, u.StudentCode, u.FullName, u.Email, u.Phone, r.RoleName, u.ClassName
  FROM Users u
  INNER JOIN Roles r ON u.RoleID = r.RoleID
`;

// POST /auth/register: đăng ký tài khoản sinh viên mới
router.post('/auth/register', async (req: Request, res: Response) => {
  const { FullName, Email, Password, StudentCode, Phone, ClassName } = req.body;

  if (!FullName?.trim() || !Email?.trim() || !Password) {
    return res.status(400).json({ message: 'Vui lòng nhập đầy đủ Họ tên, Email và Mật khẩu.' });
  }
  if (!EMAIL_PATTERN.test(Email.trim())) {
    return res.status(400).json({ message: 'Email không hợp lệ.' });
  }
  if (String(Password).length < MIN_PASSWORD_LENGTH) {
    return res.status(400).json({ message: `Mật khẩu phải có ít nhất ${MIN_PASSWORD_LENGTH} ký tự.` });
  }

  try {
    const pool = await sql.connect(config);

    const existing = await pool.request()
      .input('Email', sql.VarChar(100), Email.trim())
      .query('SELECT TOP 1 UserID FROM Users WHERE LOWER(Email) = LOWER(@Email)');
    if (existing.recordset.length > 0) {
      return res.status(400).json({ message: 'Email này đã được đăng ký trên hệ thống.' });
    }

    if (StudentCode?.trim()) {
      const codeTaken = await pool.request()
        .input('StudentCode', sql.VarChar(20), StudentCode.trim())
        .query('SELECT TOP 1 UserID FROM Users WHERE StudentCode = @StudentCode');
      if (codeTaken.recordset.length > 0) {
        return res.status(400).json({ message: 'Mã sinh viên này đã được đăng ký.' });
      }
    }

    const generatedStudentCode = StudentCode?.trim() || `SV${Date.now().toString().slice(-6)}`;

    const insertResult = await pool.request()
      .input('RoleID', sql.Int, 1)
      .input('StudentCode', sql.VarChar(20), generatedStudentCode)
      .input('FullName', sql.NVarChar(100), FullName.trim())
      .input('Email', sql.VarChar(100), Email.trim())
      .input('Phone', sql.VarChar(15), Phone || '')
      .input('PasswordHash', sql.VarChar(255), hashPassword(String(Password)))
      .input('ClassName', sql.NVarChar(100), ClassName || 'Chưa cập nhật')
      .query(`INSERT INTO Users (RoleID, StudentCode, FullName, Email, Phone, PasswordHash, ClassName, CreatedAt)
              OUTPUT INSERTED.UserID
              VALUES (@RoleID, @StudentCode, @FullName, @Email, @Phone, @PasswordHash, @ClassName, GETDATE())`);

    const userId = insertResult.recordset[0]?.UserID;
    const userRow = await pool.request()
      .input('UserID', sql.Int, userId)
      .query(`${USER_SELECT} WHERE u.UserID = @UserID`);

    const newUser = userRow.recordset[0] as User;
    await addAuditLog('REGISTER_USER', 'Users', newUser.UserID, newUser.UserID, `Sinh viên đăng ký tài khoản: ${newUser.FullName} (${newUser.Email})`);

    return res.status(201).json({ ...newUser, AccessToken: createAccessToken(newUser) });
  } catch (error) {
    return res.status(500).json({ message: 'Đăng ký thất bại.', error: (error as Error).message });
  }
});

// POST /auth/login: đăng nhập bằng Email và Password
router.post('/auth/login', async (req: Request, res: Response) => {
  const { Email, Password } = req.body;

  if (!Email || !Password) {
    return res.status(400).json({ message: 'Vui lòng nhập Email và Mật khẩu.' });
  }

  try {
    const pool = await sql.connect(config);
    const result = await pool.request()
      .input('Email', sql.VarChar(100), String(Email).trim())
      .query(`SELECT u.UserID, u.PasswordHash, u.IsActive FROM Users u WHERE LOWER(u.Email) = LOWER(@Email)`);

    const account = result.recordset[0];
    const check = account ? verifyPassword(String(Password), account.PasswordHash) : { ok: false, needsRehash: false };
    if (!account || !check.ok) {
      return res.status(401).json({ message: 'Email hoặc mật khẩu không chính xác.' });
    }
    if (!account.IsActive) {
      return res.status(403).json({ message: 'Tài khoản này đã bị khóa.' });
    }

    // Tài khoản cũ còn lưu mật khẩu thô: băm lại ngay khi đăng nhập thành công.
    if (check.needsRehash) {
      await pool.request()
        .input('UserID', sql.Int, account.UserID)
        .input('PasswordHash', sql.VarChar(255), hashPassword(String(Password)))
        .query('UPDATE Users SET PasswordHash = @PasswordHash, UpdatedAt = SYSDATETIME() WHERE UserID = @UserID');
    }

    const userRow = await pool.request()
      .input('UserID', sql.Int, account.UserID)
      .query(`${USER_SELECT} WHERE u.UserID = @UserID`);
    const user = userRow.recordset[0] as User;

    await addAuditLog('LOGIN_USER', 'Users', user.UserID, user.UserID, `Người dùng đăng nhập: ${user.FullName} (${user.RoleName})`);
    return res.json({ ...user, AccessToken: createAccessToken(user) });
  } catch (error) {
    return res.status(500).json({ message: 'Đăng nhập thất bại.', error: (error as Error).message });
  }
});

export default router;
