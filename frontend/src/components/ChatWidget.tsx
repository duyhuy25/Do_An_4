import React, { useState, useEffect, useRef } from 'react';
import { X, Send, MessageCircle, Paperclip } from 'lucide-react';
import { apiFetch, jsonBody, resolveImageUrl } from '../api';
import { ShareCard, ShareRef, encodeShare, messagePreview, parseShare } from '../chatShare';
import { ChatSharePicker } from './ChatSharePicker';

interface ChatWidgetProps {
  currentUser: any;
  recipientId: number | null;
  recipientName: string | null;
  onCloseChat: () => void;
  onPartnerChange?: (partnerId: number | null) => void;
  shareCards: ShareCard[];
  onOpenShare: (ref: ShareRef) => void;
  onRefreshShares: () => void;
}

const ChatWidget: React.FC<ChatWidgetProps> = ({ currentUser, recipientId, recipientName, onCloseChat, onPartnerChange, shareCards, onOpenShare, onRefreshShares }) => {
  const [messages, setMessages] = useState<any[]>([]);
  const [inputText, setInputText] = useState('');
  const [conversations, setConversations] = useState<any[]>([]);
  const [activePartnerId, setActivePartnerId] = useState<number | null>(recipientId);
  const [activePartnerName, setActivePartnerName] = useState<string | null>(recipientName);
  
  const [showPicker, setShowPicker] = useState(false);
  const [isSending, setIsSending] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (recipientId) {
      setActivePartnerId(recipientId);
      setActivePartnerName(recipientName);
    }
  }, [recipientId, recipientName]);

  // Báo cho nút hộp thư biết đang mở cuộc trò chuyện nào để không bật thông báo thừa.
  useEffect(() => {
    onPartnerChange?.(activePartnerId);
    setShowPicker(false);
  }, [activePartnerId, onPartnerChange]);

  const fetchMessages = async () => {
    if (!currentUser) return;
    try {
      const res = await apiFetch('/messages');
      if (res.ok) {
        const data = await res.json();
        setMessages(data);
        
        // Group into conversations
        const convMap = new Map();
        data.forEach((m: any) => {
          const partnerId = m.SenderID === currentUser.UserID ? m.ReceiverID : m.SenderID;
          const partnerName = m.SenderID === currentUser.UserID ? m.ReceiverName : m.SenderName;
          
          if (!convMap.has(partnerId)) {
            convMap.set(partnerId, {
              partnerId,
              partnerName,
              lastMessage: m.Content,
              unread: m.ReceiverID === currentUser.UserID && !m.IsRead ? 1 : 0,
              timestamp: m.CreatedAt
            });
          } else {
            const conv = convMap.get(partnerId);
            conv.lastMessage = m.Content;
            conv.timestamp = m.CreatedAt;
            if (m.ReceiverID === currentUser.UserID && !m.IsRead) {
              conv.unread += 1;
            }
          }
        });
        setConversations(Array.from(convMap.values()).sort((a: any, b: any) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()));
      }
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    fetchMessages();
    const interval = setInterval(fetchMessages, 3000); // Polling every 3s
    return () => clearInterval(interval);
  }, [currentUser]);

  useEffect(() => {
    // Scroll to bottom when active partner changes or new messages arrive
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    
    // Chỉ gọi đánh dấu đã đọc khi thật sự có tin chưa đọc từ đối tác đang mở
    const hasUnread = !!activePartnerId && !!currentUser && messages.some(
      (m) => m.SenderID === activePartnerId && m.ReceiverID === currentUser.UserID && !m.IsRead
    );
    if (hasUnread) {
      apiFetch('/messages/read', jsonBody('PUT', { SenderID: activePartnerId })).catch(console.error);
    }
  }, [messages, activePartnerId, showPicker]);

  const sendMessage = async (content: string): Promise<boolean> => {
    if (isSending) return false;
    setIsSending(true);
    try {
      const res = await apiFetch('/messages', jsonBody('POST', { ReceiverID: activePartnerId, Content: content }));
      if (res.ok) {
        fetchMessages();
        return true;
      }
      const data = await res.json().catch(() => null);
      alert(data?.message || 'Không gửi được tin nhắn.');
    } catch (err) {
      console.error(err);
      alert('Không kết nối được tới máy chủ. Vui lòng thử lại.');
    } finally {
      setIsSending(false);
    }
    return false;
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || !activePartnerId || !currentUser) return;
    if (await sendMessage(inputText)) setInputText('');
  };

  const handlePickShare = async (card: ShareCard) => {
    if (await sendMessage(encodeShare(card))) setShowPicker(false);
  };

  // Tin nhắn chứa một tin đăng: hiện thành thẻ bấm được
  const renderShare = (ref: ShareRef & { title: string }) => {
    const card = shareCards.find((c) => c.kind === ref.kind && c.id === ref.id);
    return (
      <button type="button" className="chat-share-card" onClick={() => onOpenShare(ref)} title="Bấm để xem chi tiết">
        {card?.imageUrl && <img src={resolveImageUrl(card.imageUrl)} alt="" />}
        <span className="chat-share-text">
          {card && <span>{card.label}</span>}
          <strong>{card?.title || ref.title}</strong>
          {card && <span>{card.detail}{card.isOpen ? '' : ' • Không còn mở'}</span>}
          <em>Xem chi tiết →</em>
        </span>
      </button>
    );
  };

  const currentChatMessages = messages.filter(
    m => (m.SenderID === currentUser.UserID && m.ReceiverID === activePartnerId) || 
         (m.ReceiverID === currentUser.UserID && m.SenderID === activePartnerId)
  );

  return (
    <div style={{
      position: 'fixed', bottom: 20, right: 20, zIndex: 9999,
      width: 320, height: 450, background: '#1e293b', border: '1px solid #334155',
      borderRadius: 12, display: 'flex', flexDirection: 'column',
      boxShadow: '0 10px 25px rgba(0,0,0,0.5)', overflow: 'hidden'
    }}>
      <div style={{ background: '#0f172a', padding: '10px 15px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #334155' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#f8fafc', fontWeight: 600 }}>
          {activePartnerId ? (
            <>
              <button style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 0 }} onClick={() => setActivePartnerId(null)}>
                &larr;
              </button>
              {activePartnerName}
            </>
          ) : (
            <>
              <MessageCircle size={18} color="#38bdf8" />
              Hộp thư tin nhắn
            </>
          )}
        </div>
        <button onClick={onCloseChat} style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}>
          <X size={18} />
        </button>
      </div>

      {activePartnerId ? (
        <>
          {showPicker ? (
            <ChatSharePicker
              cards={shareCards}
              currentUserId={currentUser.UserID}
              partnerId={activePartnerId}
              partnerName={activePartnerName || 'đối phương'}
              disabled={isSending}
              onPick={handlePickShare}
            />
          ) : (
          <div style={{ flex: 1, overflowY: 'auto', padding: '15px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {currentChatMessages.length === 0 ? (
              <div style={{ textAlign: 'center', color: '#64748b', marginTop: '50%' }}>Hãy là người mở lời đầu tiên!</div>
            ) : (
              currentChatMessages.map(m => {
                const isMe = m.SenderID === currentUser.UserID;
                const share = parseShare(m.Content);
                return (
                  <div key={m.MessageID} style={{ display: 'flex', justifyContent: isMe ? 'flex-end' : 'flex-start' }}>
                    {share ? renderShare(share) : <div style={{
                      maxWidth: '80%', padding: '8px 12px', borderRadius: '12px',
                      background: isMe ? '#38bdf8' : '#334155',
                      color: isMe ? '#fff' : '#f8fafc',
                      fontSize: '0.85rem'
                    }}>
                      {m.Content}
                    </div>}
                  </div>
                )
              })
            )}
            <div ref={messagesEndRef} />
          </div>
          )}
          <form onSubmit={handleSend} style={{ display: 'flex', borderTop: '1px solid #334155', padding: '10px', background: '#0f172a' }}>
            <button
              type="button"
              className={`chat-attach ${showPicker ? 'active' : ''}`}
              onClick={() => { if (!showPicker) onRefreshShares(); setShowPicker(!showPicker); }}
              title={showPicker ? 'Đóng danh sách' : 'Gửi một tin hoặc sản phẩm'}
              aria-label={showPicker ? 'Đóng danh sách tin' : 'Chọn tin hoặc sản phẩm để gửi'}
            >
              {showPicker ? <X size={18} /> : <Paperclip size={18} />}
            </button>
            <input
              type="text"
              value={inputText}
              onChange={e => setInputText(e.target.value)}
              placeholder="Nhập tin nhắn..."
              style={{ flex: 1, minWidth: 0, background: '#1e293b', border: '1px solid #334155', color: '#f8fafc', padding: '8px 12px', borderRadius: '20px', outline: 'none' }}
            />
            <button type="submit" style={{ background: 'transparent', border: 'none', color: '#38bdf8', padding: '0 10px', cursor: 'pointer' }}>
              <Send size={18} />
            </button>
          </form>
        </>
      ) : (
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {conversations.length === 0 ? (
            <div style={{ textAlign: 'center', color: '#64748b', marginTop: '50%' }}>Chưa có tin nhắn nào.</div>
          ) : (
            conversations.map(conv => (
              <div 
                key={conv.partnerId}
                onClick={() => { setActivePartnerId(conv.partnerId); setActivePartnerName(conv.partnerName); }}
                style={{ padding: '12px 15px', borderBottom: '1px solid #334155', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '10px', background: 'transparent' }}
                onMouseEnter={e => e.currentTarget.style.background = '#334155'}
                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
              >
                <div style={{ width: 40, height: 40, borderRadius: '50%', background: '#38bdf8', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontWeight: 'bold' }}>
                  {conv.partnerName.charAt(0)}
                </div>
                <div style={{ flex: 1, overflow: 'hidden' }}>
                  <div style={{ fontWeight: 600, color: '#f8fafc', fontSize: '0.9rem' }}>{conv.partnerName}</div>
                  <div style={{ fontSize: '0.75rem', color: conv.unread > 0 ? '#f8fafc' : '#94a3b8', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: conv.unread > 0 ? 700 : 400 }}>
                    {messagePreview(conv.lastMessage)}
                  </div>
                </div>
                {conv.unread > 0 && (
                  <div style={{ background: '#ef4444', color: '#fff', fontSize: '0.7rem', padding: '2px 6px', borderRadius: '10px', fontWeight: 'bold' }}>
                    {conv.unread}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};

export default ChatWidget;
