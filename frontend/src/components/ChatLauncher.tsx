import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MessageCircle, X } from 'lucide-react';
import ChatWidget from './ChatWidget';
import { apiFetch } from '../api';
import { ShareCard, ShareRef, messagePreview } from '../chatShare';
import { User } from '../types';

export interface ChatTarget {
  id: number | null;
  name: string | null;
}

interface ChatLauncherProps {
  currentUser: User;
  target: ChatTarget | null; // null = đang đóng
  onTargetChange: (target: ChatTarget | null) => void;
  shareCards: ShareCard[];
  onOpenShare: (ref: ShareRef) => void;
  onRefreshShares: () => void;
}

interface IncomingMessage {
  MessageID: number;
  SenderID: number;
  ReceiverID: number;
  SenderName: string;
  Content: string;
  IsRead: boolean;
}

const POLL_MS = 4000;
const TOAST_MS = 7000;

// Nút hộp thư: số tin chưa đọc, thông báo nổi khi có tin mới và cửa sổ chat.
export const ChatLauncher: React.FC<ChatLauncherProps> = ({ currentUser, target, onTargetChange, shareCards, onOpenShare, onRefreshShares }) => {
  const [unread, setUnread] = useState(0);
  const [toast, setToast] = useState<IncomingMessage | null>(null);
  const lastSeenId = useRef<number | null>(null);
  const activePartner = useRef<number | null>(null);
  const isOpen = target !== null;

  // Mỗi lần mở là một khóa mới, để bấm lại cùng một người vẫn vào đúng cuộc trò chuyện.
  const lastTarget = useRef(target);
  const openCount = useRef(0);
  if (lastTarget.current !== target) {
    lastTarget.current = target;
    openCount.current += 1;
  }

  const handlePartnerChange = useCallback((partnerId: number | null) => {
    activePartner.current = partnerId;
  }, []);

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const res = await apiFetch('/messages');
        if (!res.ok) return;
        const all: IncomingMessage[] = await res.json();
        if (cancelled) return;
        const incoming = all.filter((m) => m.ReceiverID === currentUser.UserID);
        setUnread(incoming.filter((m) => !m.IsRead && m.SenderID !== activePartner.current).length);

        const newestId = incoming.reduce((max, m) => Math.max(max, m.MessageID), 0);
        const previousId = lastSeenId.current;
        lastSeenId.current = Math.max(newestId, previousId ?? 0);
        // Lần tải đầu chỉ hiện số chưa đọc, không bật thông báo cho tin cũ.
        if (previousId === null) return;
        const fresh = incoming.filter((m) => m.MessageID > previousId && !m.IsRead && m.SenderID !== activePartner.current);
        if (fresh.length > 0) {
          setToast(fresh.reduce((a, b) => (b.MessageID > a.MessageID ? b : a)));
        }
      } catch {
        // Mất kết nối tạm thời: lần kiểm tra sau sẽ thử lại.
      }
    };
    check();
    const interval = setInterval(check, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [currentUser.UserID, isOpen]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  // Hiện số chưa đọc trên tiêu đề tab để thấy được cả khi đang ở tab khác.
  useEffect(() => {
    const baseTitle = document.title.replace(/^\(\d+\+?\) /, '');
    document.title = unread > 0 ? `(${unread}) ${baseTitle}` : baseTitle;
    return () => {
      document.title = baseTitle;
    };
  }, [unread]);

  const openChat = (next: ChatTarget) => {
    setToast(null);
    onTargetChange(next);
  };

  const closeChat = () => {
    activePartner.current = null;
    onTargetChange(null);
  };

  return (
    <>
      {toast && (
        <div className={`chat-toast ${isOpen ? 'above-chat' : ''}`} role="status">
          <button type="button" className="chat-toast-body" onClick={() => openChat({ id: toast.SenderID, name: toast.SenderName })}>
            <span className="chat-toast-avatar">{toast.SenderName.charAt(0)}</span>
            <span className="chat-toast-text">
              <strong>Tin nhắn mới từ {toast.SenderName}</strong>
              <span>{messagePreview(toast.Content)}</span>
            </span>
          </button>
          <button type="button" className="chat-toast-close" onClick={() => setToast(null)} aria-label="Đóng thông báo">
            <X size={16} />
          </button>
        </div>
      )}

      {!isOpen && (
        <button
          type="button"
          className="chat-launcher"
          onClick={() => openChat({ id: null, name: null })}
          title={unread > 0 ? `Bạn có ${unread} tin nhắn chưa đọc` : 'Mở hộp thư tin nhắn'}
        >
          <MessageCircle size={24} />
          {unread > 0 && <span className="chat-unread-badge">{unread > 99 ? '99+' : unread}</span>}
        </button>
      )}

      {target && (
        <ChatWidget
          key={openCount.current}
          currentUser={currentUser}
          recipientId={target.id}
          recipientName={target.name}
          onPartnerChange={handlePartnerChange}
          onCloseChat={closeChat}
          shareCards={shareCards}
          onOpenShare={onOpenShare}
          onRefreshShares={onRefreshShares}
        />
      )}
    </>
  );
};
