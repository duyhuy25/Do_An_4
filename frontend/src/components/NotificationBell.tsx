import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, X } from 'lucide-react';
import { apiFetch, jsonBody } from '../api';
import { AppNotification } from '../types';

interface NotificationBellProps {
  onOpen: (notification: AppNotification) => void;
  onNew: () => void; // có thông báo mới: trang nên tải lại dữ liệu
}

const POLL_MS = 5000;
const TOAST_MS = 8000;

function timeAgo(seconds: number): string {
  if (seconds < 60) return 'Vừa xong';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} phút trước`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} giờ trước`;
  return `${Math.floor(seconds / 86400)} ngày trước`;
}

export const NotificationBell: React.FC<NotificationBellProps> = ({ onOpen, onNew }) => {
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [toast, setToast] = useState<AppNotification | null>(null);
  const lastSeenId = useRef<number | null>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const onNewRef = useRef(onNew);
  onNewRef.current = onNew;

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const res = await apiFetch('/notifications');
        if (!res.ok) return;
        const list: AppNotification[] = await res.json();
        if (cancelled) return;
        setNotifications(list);

        const newestId = list.reduce((max, n) => Math.max(max, n.NotificationID), 0);
        const previousId = lastSeenId.current;
        lastSeenId.current = Math.max(newestId, previousId ?? 0);
        // Lần tải đầu chỉ hiện số chưa đọc, không bật khung nổi cho thông báo cũ.
        if (previousId === null) return;
        const fresh = list.filter((n) => n.NotificationID > previousId && !n.IsRead);
        if (fresh.length > 0) {
          setToast(fresh.reduce((a, b) => (b.NotificationID > a.NotificationID ? b : a)));
          onNewRef.current();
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
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  // Bấm ra ngoài thì đóng danh sách
  useEffect(() => {
    if (!isOpen) return;
    const close = (e: MouseEvent) => {
      if (!wrapper.current?.contains(e.target as Node)) setIsOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [isOpen]);

  const unread = notifications.filter((n) => !n.IsRead).length;

  const markRead = (notificationId?: number) => {
    setNotifications((list) => list.map((n) => (!notificationId || n.NotificationID === notificationId ? { ...n, IsRead: true } : n)));
    apiFetch('/notifications/read', jsonBody('PUT', { NotificationID: notificationId })).catch(console.error);
  };

  const open = (notification: AppNotification) => {
    if (!notification.IsRead) markRead(notification.NotificationID);
    setIsOpen(false);
    setToast(null);
    onOpen(notification);
  };

  return (
    <div className="notif" ref={wrapper}>
      <button
        type="button"
        className="btn btn-secondary btn-sm notif-button"
        onClick={() => { setIsOpen(!isOpen); setToast(null); }}
        aria-expanded={isOpen}
        aria-label={unread > 0 ? `Thông báo, ${unread} chưa đọc` : 'Thông báo'}
        title="Thông báo"
      >
        <Bell size={16} />
        {unread > 0 && <span className="chat-unread-badge">{unread}</span>}
      </button>

      {isOpen && (
        <div className="notif-panel">
          <div className="notif-panel-header">
            <strong>Thông báo</strong>
            {unread > 0 && (
              <button type="button" onClick={() => markRead()}>Đánh dấu đã đọc hết</button>
            )}
          </div>
          <div className="notif-list">
            {notifications.length === 0 ? (
              <p className="notif-empty">Bạn chưa có thông báo nào.</p>
            ) : (
              notifications.map((n) => (
                <button type="button" key={n.NotificationID} className={`notif-item ${n.IsRead ? '' : 'unread'}`} onClick={() => open(n)}>
                  <strong>{n.Title}</strong>
                  <span>{n.Message}</span>
                  <small>{timeAgo(n.AgeSeconds)}</small>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {toast && !isOpen && createPortal(
        <div className="chat-toast notif-toast" role="status">
          <button type="button" className="chat-toast-body" onClick={() => open(toast)}>
            <span className="chat-toast-avatar"><Bell size={18} /></span>
            <span className="chat-toast-text">
              <strong>{toast.Title}</strong>
              <span>{toast.Message}</span>
            </span>
          </button>
          <button type="button" className="chat-toast-close" onClick={() => setToast(null)} aria-label="Đóng thông báo">
            <X size={16} />
          </button>
        </div>,
        document.body
      )}
    </div>
  );
};
