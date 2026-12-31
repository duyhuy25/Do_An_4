import React, { useState } from 'react';
import { ShareCard, ShareKind } from '../chatShare';
import { resolveImageUrl } from '../api';

interface ChatSharePickerProps {
  cards: ShareCard[];
  currentUserId: number;
  partnerId: number;
  partnerName: string;
  disabled: boolean;
  onPick: (card: ShareCard) => void;
}

const TABS: { kind: ShareKind; label: string }[] = [
  { kind: 'post', label: 'Giao việc' },
  { kind: 'lost', label: 'Đồ mất' },
  { kind: 'item', label: 'Đồ nhặt' }
];

// Danh sách tin để chọn gửi trong chat. Tin của hai người đang trò chuyện xếp trên cùng.
export const ChatSharePicker: React.FC<ChatSharePickerProps> = ({ cards, currentUserId, partnerId, partnerName, disabled, onPick }) => {
  const [kind, setKind] = useState<ShareKind>('post');
  const [search, setSearch] = useState('');

  const rank = (card: ShareCard) => (card.ownerId === partnerId ? 0 : card.ownerId === currentUserId ? 1 : 2);
  const shown = cards
    .filter((c) => c.kind === kind && (c.isOpen || rank(c) < 2) && c.title.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => rank(a) - rank(b) || Number(b.isOpen) - Number(a.isOpen) || b.id - a.id);

  return (
    <div className="chat-picker">
      <div className="chat-picker-tabs">
        {TABS.map((tab) => (
          <button type="button" key={tab.kind} className={kind === tab.kind ? 'active' : ''} onClick={() => setKind(tab.kind)}>
            {tab.label}
          </button>
        ))}
      </div>
      <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm theo tên..." aria-label="Tìm tin để gửi" />
      <div className="chat-picker-list">
        {shown.length === 0 ? (
          <p>Không có tin nào phù hợp.</p>
        ) : (
          shown.map((card) => (
            <button type="button" key={card.id} className="chat-picker-item" disabled={disabled} onClick={() => onPick(card)} title="Bấm để gửi">
              {card.imageUrl ? <img src={resolveImageUrl(card.imageUrl)} alt="" /> : <span className="chat-share-noimg">📌</span>}
              <span className="chat-share-text">
                <strong>{card.title}</strong>
                <span>{card.detail}{card.isOpen ? '' : ' • Không còn mở'}</span>
                {rank(card) < 2 && <em>{rank(card) === 0 ? `Tin của ${partnerName}` : 'Tin của bạn'}</em>}
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  );
};
