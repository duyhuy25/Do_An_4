import { User } from './types';

// Backend chạy cùng máy với trang web, nên điện thoại mở bằng IP của máy tính cũng gọi đúng chỗ.
export const SERVER_BASE = `http://${window.location.hostname}:3000`;
export const API_BASE = `${SERVER_BASE}/api`;

// Ảnh upload lưu dạng "/uploads/..." còn ảnh mẫu là URL đầy đủ: chỉ ghép SERVER_BASE cho loại đầu.
export function resolveImageUrl(url?: string | null): string {
  if (!url) return '';
  return /^https?:\/\//i.test(url) ? url : `${SERVER_BASE}${url}`;
}

const SESSION_KEY = 'lost_found_user';
export const AUTH_EXPIRED_EVENT = 'auth-expired';

export function getStoredUser(): User | null {
  const saved = sessionStorage.getItem(SESSION_KEY);
  if (!saved) return null;
  try {
    return JSON.parse(saved) as User;
  } catch {
    return null;
  }
}

export function storeUser(user: User | null) {
  if (user) sessionStorage.setItem(SESSION_KEY, JSON.stringify(user));
  else sessionStorage.removeItem(SESSION_KEY);
}

// Gọi API kèm token của người đang đăng nhập. Token hết hạn (401) sẽ phát sự kiện để App đăng xuất.
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = getStoredUser()?.AccessToken;
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const res = await fetch(`${API_BASE}${path}`, { cache: 'no-store', ...init, headers });
  if (res.status === 401 && token) {
    window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
  }
  return res;
}

export function jsonBody(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  };
}

export async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    return data?.message || fallback;
  } catch {
    return fallback;
  }
}
