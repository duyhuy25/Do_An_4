import { Request, Response } from 'express';
import { sql, config, addAuditLog } from '../config/db';
import { User } from '../types';
import { createAccessToken } from '../middleware/optionalAuth';
import { hashPassword, verifyPassword } from '../utils/password';
import { HttpError, createRouter, readText, sendError } from '../utils/http';

const router = createRouter();

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 6;

const USER_SELECT = `
  SELECT u.UserID, u.RoleID, u.StudentCode, u.FullName, u.Email, u.Phone, r.RoleName, u.ClassName
  FROM Users u
  INNER JOIN Roles r ON u.RoleID = r.RoleID
`;

// POST /auth/register: đăng ký tài khoản sinh viên mới
router.post('/auth/register', async (req: Request, res: Response) => {
  const FullName = readText(req.body.FullName, 'Họ tên', 100, true);
  const Email = readText(req.body.Email, 'Email', 100, true);
  const StudentCode = readText(req.body.StudentCode, 'Mã sinh viên', 20);
  const Phone = readText(req.body.Phone, 'Số điện thoại', 15);
  const ClassName = readText(req.body.ClassName, 'Lớp', 100);
  const { Password } = req.body;
  if (typeof Password !== 'string' || Password.length < MIN_PASSWORD_LENGTH) {
    throw new HttpError(400, `Mật khẩu phải có ít nhất ${MIN_PASSWORD_LENGTH} ký tự.`);
  }
  if (!EMAIL_PATTERN.test(Email)) throw new HttpError(400, 'Email không hợp lệ.');
  if (Phone && !/^\+?[0-9 .-]{8,15}$/.test(Phone)) throw new HttpError(400, 'Số điện thoại không hợp lệ.');

  try {
    const pool = await sql.connect(config);

    const existing = await pool.request()
      .input('Email', sql.VarChar(100), Email)
      .query('SELECT TOP 1 UserID FROM Users WHERE LOWER(Email) = LOWER(@Email)');
    if (existing.recordset.length > 0) {
      return res.status(400).json({ message: 'Email này đã được đăng ký trên hệ thống.' });
    }

    if (StudentCode) {
      const codeTaken = await pool.request()
        .input('StudentCode', sql.VarChar(20), StudentCode)
        .query('SELECT TOP 1 UserID FROM Users WHERE StudentCode = @StudentCode');
      if (codeTaken.recordset.length > 0) {
        return res.status(400).json({ message: 'Mã sinh viên này đã được đăng ký.' });
      }
    }

    const generatedStudentCode = StudentCode || `SV${Date.now().toString().slice(-6)}`;

    const insertResult = await pool.request()
      .input('RoleID', sql.Int, 1)
      .input('StudentCode', sql.VarChar(20), generatedStudentCode)
      .input('FullName', sql.NVarChar(100), FullName)
      .input('Email', sql.VarChar(100), Email)
      .input('Phone', sql.VarChar(15), Phone)
      .input('PasswordHash', sql.VarChar(255), hashPassword(Password))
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
    return sendError(res, error, 'Đăng ký thất bại.');
  }
});

// POST /auth/login: đăng nhập bằng Email và Password
router.post('/auth/login', async (req: Request, res: Response) => {
  const { Email, Password } = req.body;

  if (typeof Email !== 'string' || typeof Password !== 'string' || !Email || !Password) {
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
    return sendError(res, error, 'Đăng nhập thất bại.');
  }
});

export default router;
