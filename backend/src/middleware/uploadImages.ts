import fs from 'fs';
import path from 'path';
import multer from 'multer';

const uploadDirectory = path.resolve(process.cwd(), 'uploads');
fs.mkdirSync(uploadDirectory, { recursive: true });

// Đuôi tệp lấy theo loại ảnh, không theo tên người dùng gửi, để không lưu được .html hay .svg có mã độc.
const IMAGE_EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif'
};

const storage = multer.diskStorage({
  destination: (_req, _file, callback) => callback(null, uploadDirectory),
  filename: (_req, file, callback) => {
    callback(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${IMAGE_EXTENSIONS[file.mimetype]}`);
  }
});

const imageFilter: multer.Options['fileFilter'] = (_req, file, callback) => {
  if (IMAGE_EXTENSIONS[file.mimetype]) {
    callback(null, true);
    return;
  }
  callback(Object.assign(new Error('Chỉ hỗ trợ ảnh JPG, PNG, WEBP hoặc GIF.'), { isInvalidImage: true }));
};

// Xóa các ảnh vừa upload khi việc lưu vào DB thất bại, tránh để lại file rác.
export function removeUploadedFiles(files: Express.Multer.File[] | undefined) {
  for (const file of files || []) {
    fs.promises.unlink(file.path).catch(() => undefined);
  }
}

// Xóa ảnh trên đĩa của bài đã bị xóa. Chỉ nhận đúng tên tệp do server đặt, bỏ qua ảnh từ link ngoài.
export function removeStoredImages(imageUrls: string[]) {
  for (const url of imageUrls) {
    const fileName = /^\/uploads\/(\d+-\d+\.\w+)$/.exec(url)?.[1];
    if (fileName) fs.promises.unlink(path.join(uploadDirectory, fileName)).catch(() => undefined);
  }
}

export const uploadImages = multer({
  storage,
  fileFilter: imageFilter,
  limits: { files: 10, fileSize: 5 * 1024 * 1024 }
});
