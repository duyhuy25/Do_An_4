import express, { NextFunction, Request, Response, Router } from 'express';
import multer from 'multer';
import { sql } from '../config/db';
import { removeUploadedFiles } from '../middleware/uploadImages';

// Lỗi nghiệp vụ có mã HTTP và thông báo cho người dùng.
export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// Trả lỗi về client. Lỗi hệ thống chỉ ghi log, không gửi chi tiết SQL ra ngoài.
export function sendError(res: Response, error: unknown, fallback: string) {
  if (error instanceof HttpError) return res.status(error.status).json({ message: error.message });

  const sqlNumber = (error as { number?: number })?.number;
  if (sqlNumber === 2601 || sqlNumber === 2627) return res.status(409).json({ message: 'Dữ liệu này đã tồn tại.' });
  if (sqlNumber === 547) return res.status(400).json({ message: 'Dữ liệu được chọn không hợp lệ hoặc không còn tồn tại.' });

  console.error(fallback, error);
  return res.status(500).json({ message: fallback });
}

// Router có sẵn: kiểm tra id trên đường dẫn, và chuyển lỗi của hàm async sang bộ xử lý lỗi chung.
// Express 4 không tự bắt lỗi async: nếu bỏ sót, một request sai kiểu dữ liệu sẽ làm sập cả server.
export function createRouter(): Router {
  const router = express.Router();
  for (const name of ['id', 'commentId']) {
    router.param(name, (_req, _res, next, value) => {
      const id = Number(value);
      next(Number.isInteger(id) && id > 0 && id <= 2147483647 ? undefined : new HttpError(400, 'Mã không hợp lệ.'));
    });
  }
  for (const method of ['get', 'post', 'put', 'delete'] as const) {
    const register = (router[method] as Function).bind(router);
    (router as any)[method] = (path: string, ...handlers: Function[]) =>
      register(path, ...handlers.map((handler) => (req: Request, res: Response, next: NextFunction) => {
        try {
          const result = handler(req, res, next);
          if (result instanceof Promise) result.catch(next);
        } catch (error) {
          next(error);
        }
      }));
  }
  return router;
}

export function errorHandler(error: any, req: Request, res: Response, next: NextFunction) {
  if (res.headersSent) return next(error);
  removeUploadedFiles(req.files as Express.Multer.File[] | undefined);
  if (error instanceof multer.MulterError) {
    const message = error.code === 'LIMIT_FILE_SIZE' ? 'Mỗi ảnh tối đa 5 MB.'
      : error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE' ? 'Chỉ được gửi tối đa 10 ảnh.'
        : 'Tệp tải lên không hợp lệ.';
    return res.status(400).json({ message });
  }
  if (error?.isInvalidImage) return res.status(400).json({ message: error.message });
  if (error?.type === 'entity.too.large') return res.status(413).json({ message: 'Dữ liệu gửi lên quá lớn.' });
  if (error?.type === 'entity.parse.failed') return res.status(400).json({ message: 'Dữ liệu gửi lên không đúng định dạng.' });
  return sendError(res, error, 'Có lỗi hệ thống. Vui lòng thử lại.');
}

// ===== Đọc và kiểm tra dữ liệu gửi lên =====

export function readText(value: unknown, label: string, max: number, required = false): string {
  if (value !== undefined && value !== null && typeof value !== 'string') throw new HttpError(400, `${label} không hợp lệ.`);
  const text = (value ?? '').trim();
  if (required && !text) throw new HttpError(400, `${label} không được để trống.`);
  if (text.length > max) throw new HttpError(400, `${label} tối đa ${max} ký tự.`);
  return text;
}

export function readPhone(value: unknown, label: string): string {
  const phone = readText(value, label, 15);
  if (phone && !/^\+?[0-9 .-]{8,15}$/.test(phone)) throw new HttpError(400, `${label} không hợp lệ.`);
  return phone;
}

export function readId(value: unknown, label: string): number | null {
  if (value === undefined || value === null || value === '') return null;
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0 || id > 2147483647) throw new HttpError(400, `${label} không hợp lệ.`);
  return id;
}

export function readRequiredId(value: unknown, label: string): number {
  const id = readId(value, label);
  if (id === null) throw new HttpError(400, `Vui lòng chọn ${label.toLowerCase()}.`);
  return id;
}

const MAX_MONEY = 9_999_999_999; // vừa cột DECIMAL(12,2)

export function readMoney(value: unknown, label: string): number | null {
  if (value === undefined || value === null || value === '') return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || amount > MAX_MONEY) throw new HttpError(400, `${label} không hợp lệ.`);
  return amount;
}

export function readDate(value: unknown, label: string): Date | null {
  if (value === undefined || value === null || value === '') return null;
  // "2026-12-31" không kèm giờ được JavaScript hiểu là giờ UTC, nên thêm giờ để tính theo giờ địa phương.
  const text = String(value);
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text}T00:00:00` : text);
  if (Number.isNaN(date.getTime()) || date.getFullYear() < 2000 || date.getFullYear() > 2100) {
    throw new HttpError(400, `${label} không hợp lệ.`);
  }
  return date;
}

export function readPastDate(value: unknown, label: string): Date {
  const date = readDate(value, label) ?? new Date();
  if (date.getTime() > Date.now() + 60 * 1000) throw new HttpError(400, `${label} không thể ở tương lai.`);
  return date;
}

export function readFutureDate(value: unknown, label: string): Date | null {
  const date = readDate(value, label);
  if (date && date.getTime() <= Date.now()) throw new HttpError(400, `${label} phải ở tương lai.`);
  return date;
}

// Danh mục, địa điểm, kho đã bị xóa mềm (IsActive = 0) thì không được chọn cho tin mới.
const REFERENCES = {
  Categories: ['CategoryID', 'Danh mục'],
  ClassifiedCategories: ['ClassifiedCategoryID', 'Danh mục'],
  Locations: ['LocationID', 'Địa điểm'],
  StorageLocations: ['StorageLocationID', 'Kho']
} as const;

export async function assertActive(newRequest: () => sql.Request, table: keyof typeof REFERENCES, id: number | null) {
  if (id === null) return;
  const [column, label] = REFERENCES[table];
  const result = await newRequest().input('ID', sql.Int, id).query(`SELECT 1 AS ok FROM ${table} WHERE ${column} = @ID AND IsActive = 1`);
  if (result.recordset.length === 0) throw new HttpError(400, `${label} được chọn không tồn tại hoặc đã ngừng sử dụng.`);
}
