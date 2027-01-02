import { ClassifiedPostType } from './types';

export interface PostTypeMeta {
  label: string;
  icon: string;
  color: string;
  bg: string;
}

// Nhãn hiển thị cho mọi loại tin rao vặt (khớp với ràng buộc CK_ClassifiedPosts_Type trong DB).
export const POST_TYPE_META: Record<ClassifiedPostType, PostTypeMeta> = {
  SELL: { label: 'Thanh lý / Bán', icon: '🏷️', color: '#10b981', bg: 'rgba(16, 185, 129, 0.15)' },
  BUY: { label: 'Cần mua', icon: '🔎', color: '#38bdf8', bg: 'rgba(56, 189, 248, 0.15)' },
  RENT: { label: 'Pass phòng', icon: '🏠', color: '#818cf8', bg: 'rgba(129, 140, 248, 0.15)' },
  ROOMMATE: { label: 'Tìm ở ghép', icon: '👥', color: '#fbbf24', bg: 'rgba(251, 191, 36, 0.15)' },
  DELIVERY: { label: 'Giao hàng / Ship', icon: '🛵', color: '#f43f5e', bg: 'rgba(244, 63, 94, 0.15)' },
  SERVICES: { label: 'Dịch vụ sinh viên', icon: '🛠️', color: '#a78bfa', bg: 'rgba(167, 139, 250, 0.15)' },
  HELP: { label: 'Nhờ giúp đỡ', icon: '🤝', color: '#fca5a5', bg: 'rgba(252, 165, 165, 0.15)' },
  FREE_GIVEAWAY: { label: 'Tặng miễn phí', icon: '🎁', color: '#34d399', bg: 'rgba(52, 211, 153, 0.15)' }
};

const POST_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Chờ duyệt', APPROVED: 'Đang mở', IN_PROGRESS: 'Đang thực hiện', SOLD: 'Đã hoàn thành', EXPIRED: 'Hết hạn', REJECTED: 'Bị từ chối'
};

// CLOSED: người đăng ẩn bài, hoặc đơn đã có người nhận rồi bị đóng.
export const getPostStatusLabel = (post: { Status: string; AssignedToUserID?: number | null }): string =>
  post.Status === 'CLOSED' ? (post.AssignedToUserID ? 'Đã kết thúc' : 'Đã ẩn') : POST_STATUS_LABELS[post.Status] || post.Status;

export const getPostTypeMeta = (type: string): PostTypeMeta =>
  POST_TYPE_META[type as ClassifiedPostType] || { label: type, icon: '📌', color: '#94a3b8', bg: 'rgba(148, 163, 184, 0.15)' };
