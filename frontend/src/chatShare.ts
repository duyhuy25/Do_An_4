import { getPostTypeMeta } from './classifiedMeta';
import { ClassifiedPost, Item, LostReport } from './types';

// Tin được gửi trong chat lưu ngay trong nội dung tin nhắn: "[[post:9]] Tiêu đề".
// post = đơn giao việc / rao vặt, lost = tin báo mất, item = đồ nhặt được.
export type ShareKind = 'post' | 'lost' | 'item';

export interface ShareRef {
  kind: ShareKind;
  id: number;
}

export interface ShareCard extends ShareRef {
  title: string;
  label: string;
  detail: string;
  imageUrl?: string;
  ownerId?: number;
  isOpen: boolean;
}

const SHARE_PATTERN = /^\[\[(post|lost|item):(\d+)\]\] ?([^]*)$/;

export function encodeShare(card: ShareCard): string {
  return `[[${card.kind}:${card.id}]] ${card.title}`;
}

export function parseShare(content: string): (ShareRef & { title: string }) | null {
  const match = SHARE_PATTERN.exec(content);
  return match ? { kind: match[1] as ShareKind, id: Number(match[2]), title: match[3] } : null;
}

// Dòng xem trước trong hộp thư và khung thông báo
export function messagePreview(content: string): string {
  const share = parseShare(content);
  return share ? `📎 ${share.title}` : content;
}

// Chỉ lấy tin đã duyệt để đối phương luôn xem được.
export function buildShareCards(posts: ClassifiedPost[], lostReports: LostReport[], items: Item[]): ShareCard[] {
  const hidden = ['PENDING', 'REJECTED'];
  return [
    ...posts.filter((p) => !hidden.includes(p.Status)).map((p): ShareCard => {
      const meta = getPostTypeMeta(p.PostType);
      return {
        kind: 'post', id: p.PostID, title: p.Title, label: `${meta.icon} ${meta.label}`,
        detail: p.Price ? `${Number(p.Price).toLocaleString('vi-VN')} ₫` : 'Thỏa thuận / Miễn phí',
        imageUrl: p.ImageURL, ownerId: p.UserID, isOpen: p.Status === 'APPROVED'
      };
    }),
    ...lostReports.filter((r) => ![...hidden, 'CLOSED'].includes(r.Status)).map((r): ShareCard => ({
      kind: 'lost', id: r.LostReportID, title: r.Title, label: '📢 Báo mất',
      detail: r.LocationName || r.CategoryName, imageUrl: r.ImageURL, ownerId: r.UserID, isOpen: r.Status === 'APPROVED'
    })),
    ...items.filter((i) => !hidden.includes(i.FoundReportStatus || '') && !(i.Status === 'FOUND' && i.FoundReportStatus === 'CLOSED')).map((i): ShareCard => ({
      kind: 'item', id: i.ItemID, title: i.ItemName, label: '📦 Đồ nhặt được',
      detail: i.LocationName || i.CategoryName, imageUrl: i.ImageURL, ownerId: i.FoundByUserID,
      isOpen: ['FOUND', 'RECEIVED', 'STORED', 'VERIFYING'].includes(i.Status)
    }))
  ];
}
