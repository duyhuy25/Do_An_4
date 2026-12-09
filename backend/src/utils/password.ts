import crypto from 'crypto';

const PREFIX = 'scrypt';
const KEY_LENGTH = 64;

// Kết quả có dạng "scrypt$<salt>$<hash>" (khoảng 168 ký tự, vừa cột PasswordHash VARCHAR(255)).
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, KEY_LENGTH).toString('hex');
  return `${PREFIX}$${salt}$${hash}`;
}

function safeEqual(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// needsRehash = true khi mật khẩu trong DB vẫn là dạng thô cũ: đăng nhập đúng thì băm lại ngay.
export function verifyPassword(password: string, stored: string): { ok: boolean; needsRehash: boolean } {
  const parts = stored.split('$');
  if (parts.length === 3 && parts[0] === PREFIX) {
    const [, salt, hash] = parts;
    const candidate = crypto.scryptSync(password, salt, KEY_LENGTH);
    return { ok: safeEqual(candidate, Buffer.from(hash, 'hex')), needsRehash: false };
  }

  const ok = safeEqual(Buffer.from(password), Buffer.from(stored));
  return { ok, needsRehash: ok };
}
