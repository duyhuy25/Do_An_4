import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { sql, config } from '../config/db';

export interface AuthenticatedUser {
  userId: number;
  roleId: number;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthenticatedUser;
    }
  }
}

export const ROLE = { STUDENT: 1, STAFF: 2, ADMIN: 3 } as const;

export const isStaffRole = (roleId?: number) => roleId === ROLE.STAFF || roleId === ROLE.ADMIN;

const authSecret = process.env.AUTH_SECRET || 'development-only-secret';
if (!process.env.AUTH_SECRET) {
  console.warn('[auth] AUTH_SECRET chưa được cấu hình trong .env, đang dùng khóa mặc định chỉ dành cho môi trường phát triển.');
}

const TOKEN_LIFETIME_MS = 8 * 60 * 60 * 1000;

const sign = (payload: string) =>
  crypto.createHmac('sha256', authSecret).update(payload).digest('base64url');

export function createAccessToken(user: { UserID: number; RoleID: number }): string {
  const payload = Buffer.from(JSON.stringify({ userId: user.UserID, roleId: user.RoleID, exp: Date.now() + TOKEN_LIFETIME_MS })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

function readToken(req: Request): AuthenticatedUser | undefined {
  const token = req.header('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return undefined;

  const [payload, signature] = token.split('.');
  if (!payload || !signature) return undefined;

  const expected = Buffer.from(sign(payload));
  const received = Buffer.from(signature);
  if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) return undefined;

  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString()) as AuthenticatedUser & { exp: number };
    if (Number.isInteger(data.userId) && Number.isInteger(data.roleId) && data.exp > Date.now()) {
      return { userId: data.userId, roleId: data.roleId };
    }
  } catch {
    // Token không giải mã được thì coi như chưa đăng nhập.
  }
  return undefined;
}

// Token còn hạn nhưng tài khoản có thể vừa bị khóa hoặc đổi quyền, nên luôn hỏi lại DB.
async function readAuthUser(req: Request): Promise<AuthenticatedUser | undefined> {
  const token = readToken(req);
  if (!token) return undefined;
  const pool = await sql.connect(config);
  const result = await pool.request()
    .input('UserID', sql.Int, token.userId)
    .query('SELECT RoleID FROM Users WHERE UserID = @UserID AND IsActive = 1');
  const account = result.recordset[0];
  return account ? { userId: token.userId, roleId: account.RoleID } : undefined;
}

// Dùng cho các trang công khai: có token hợp lệ thì gắn người dùng, không có thì vẫn cho qua.
export async function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  req.authUser = await readAuthUser(req);
  next();
}

// Bắt buộc đăng nhập.
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const user = await readAuthUser(req);
  if (!user) {
    return res.status(401).json({ message: 'Vui lòng đăng nhập (hoặc đăng nhập lại) để thực hiện thao tác này.' });
  }
  req.authUser = user;
  next();
}

// Bắt buộc là Nhân viên hoặc Quản trị viên.
export function requireStaff(req: Request, res: Response, next: NextFunction) {
  return requireAuth(req, res, () => {
    if (!isStaffRole(req.authUser?.roleId)) {
      return res.status(403).json({ message: 'Chỉ Nhân viên hoặc Quản trị viên mới được thực hiện thao tác này.' });
    }
    next();
  });
}
