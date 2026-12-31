import React, { useState } from 'react';
import { getPostTypeMeta } from '../classifiedMeta';
import { resolveImageUrl } from '../api';
import {
  X,
  Phone,
  MessageSquare,
  MapPin,
  Calendar,
  Clock,
  Eye,
  CheckCircle,
  AlertTriangle,
  Send,
  User as UserIcon,
  DollarSign,
  Tag,
  ShieldCheck,
  Trash2,
  ExternalLink
} from 'lucide-react';
import { ClassifiedPost, User } from '../types';

interface ClassifiedDetailModalProps {
  post: ClassifiedPost;
  currentUser: User | null;
  onClose: () => void;
  authorActions?: React.ReactNode; // nút ẩn / hiện lại / xóa của người đăng
  onOpenAuth: () => void;
  onAssignPost: (postId: number) => Promise<unknown> | void;
  onCancelAssignPost: (postId: number) => Promise<unknown> | void;
  onUpdateStatus: (postId: number, status: string) => Promise<unknown> | void;
  onAddComment: (postId: number, commentText: string) => Promise<unknown> | void;
  onDeleteComment: (postId: number, commentId: number) => Promise<unknown> | void;
  onOpenReport: (post: ClassifiedPost) => void;
  onOpenChat: (userId: number, userName: string) => void;
  inline?: boolean;
}

export const ClassifiedDetailModal: React.FC<ClassifiedDetailModalProps> = ({
  post,
  currentUser,
  onClose,
  authorActions,
  onOpenAuth,
  onAssignPost,
  onCancelAssignPost,
  onUpdateStatus,
  onAddComment,
  onDeleteComment,
  onOpenReport,
  onOpenChat,
  inline = false
}) => {
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const [newComment, setNewComment] = useState('');
  const [isSubmittingComment, setIsSubmittingComment] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);

  const images = post.Images && post.Images.length > 0
    ? post.Images
    : post.ImageURL
      ? [{ ImageID: 1, PostID: post.PostID, ImageURL: post.ImageURL, IsPrimary: true, CreatedAt: post.CreatedAt }]
      : [];

  const isAuthor = currentUser && currentUser.UserID === post.UserID;
  const isAssigned = currentUser && currentUser.UserID === post.AssignedToUserID;
  const isAdminOrStaff = currentUser && (currentUser.RoleID === 2 || currentUser.RoleID === 3 || currentUser.RoleName === 'Admin' || currentUser.RoleName === 'Staff');

  const postTypeLabel = getPostTypeMeta(post.PostType);

  const handleCommentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComment.trim()) return;
    if (!currentUser) {
      onOpenAuth();
      return;
    }

    try {
      setIsSubmittingComment(true);
      await onAddComment(post.PostID, newComment.trim());
      setNewComment('');
    } catch (err) {
      console.error(err);
    } finally {
      setIsSubmittingComment(false);
    }
  };

  const handleAssign = async () => {
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    try {
      setActionLoading(true);
      await onAssignPost(post.PostID);
    } catch (err) {
      console.error(err);
    } finally {
      setActionLoading(false);
    }
  };

  const handleCancelAssign = async () => {
    if (!window.confirm(isAssigned ? 'Bạn muốn hủy nhận việc này?' : 'Bạn muốn hủy người đang nhận? Đơn sẽ mở lại cho người khác nhận.')) return;
    try {
      setActionLoading(true);
      await onCancelAssignPost(post.PostID);
    } catch (err) {
      console.error(err);
    } finally {
      setActionLoading(false);
    }
  };

  const handleCompleteTransaction = async () => {
    try {
      setActionLoading(true);
      await onUpdateStatus(post.PostID, post.PostType === 'SELL' ? 'SOLD' : 'CLOSED');
    } catch (err) {
      console.error(err);
    } finally {
      setActionLoading(false);
    }
  };

  const formatPrice = (price?: number | null) => {
    if (price === null || price === undefined || price === 0) {
      return 'Thỏa thuận / Miễn phí';
    }
    return `${Number(price).toLocaleString('vi-VN')} ₫`;
  };

  const effectivePhone = post.ContactPhone || post.UserPhone;
  const effectiveZalo = post.ContactZalo || effectivePhone;

  const wrapperStyle = inline ? { width: '100%', animation: 'fadeIn 0.3s ease' } : {};
  const cardClass = inline ? 'inline-detail-view' : 'modal-card';

  const content = (
      <div className={cardClass} style={inline ? wrapperStyle : { maxWidth: '840px', width: '92%' }}>
        <div className="modal-header" style={inline ? { paddingBottom: '1rem', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' } : {}}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            {inline && (
              <button 
                onClick={onClose} 
                className="btn btn-secondary btn-sm"
                style={{ marginRight: '0.5rem', padding: '0.4rem 0.8rem' }}
              >
                🔙 Quay lại
              </button>
            )}
            <span
              style={{
                backgroundColor: postTypeLabel.bg,
                color: postTypeLabel.color,
                padding: '0.25rem 0.65rem',
                borderRadius: '6px',
                fontWeight: 700,
                fontSize: '0.8rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem'
              }}
            >
              <span>{postTypeLabel.icon}</span>
              <span>{postTypeLabel.label}</span>
            </span>
            <span className={`card-badge badge-status-${post.Status.toLowerCase()}`}>
              {post.Status === 'APPROVED' ? 'Đang hiển thị' :
               post.Status === 'PENDING' ? 'Chờ duyệt' :
               post.Status === 'IN_PROGRESS' ? 'Đang thực hiện' :
               post.Status === 'SOLD' ? 'Đã hoàn thành' :
               post.Status === 'EXPIRED' ? 'Hết hạn' : post.Status}
            </span>
            <span style={{ color: '#64748b', fontSize: '0.8rem' }}>
              Mã tin: #CP-{post.PostID}
            </span>
          </div>
          {!inline && (
            <button className="btn-close" onClick={onClose}>
              <X size={20} />
            </button>
          )}
        </div>

        <div className="modal-body">
          {/* Main info row: Image & Highlights */}
          <div style={{ display: 'grid', gridTemplateColumns: images.length > 0 ? '1fr 1fr' : '1fr', gap: '1.25rem', marginBottom: '1.25rem' }}>
            {/* Gallery */}
            {images.length > 0 && (
              <div>
                <div
                  style={{
                    width: '100%',
                    height: '270px',
                    borderRadius: '12px',
                    overflow: 'hidden',
                    backgroundColor: '#1e293b',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    border: '1px solid rgba(255, 255, 255, 0.08)'
                  }}
                >
                  <img
                    src={resolveImageUrl(images[selectedImageIndex]?.ImageURL)}
                    alt={post.Title}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    onError={(e) => {
                      (e.target as HTMLElement).style.display = 'none';
                    }}
                  />
                </div>
                {images.length > 1 && (
                  <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.5rem', overflowX: 'auto', paddingBottom: '4px' }}>
                    {images.map((img, idx) => (
                      <div
                        key={img.ImageID || idx}
                        onClick={() => setSelectedImageIndex(idx)}
                        style={{
                          width: '56px',
                          height: '56px',
                          borderRadius: '8px',
                          overflow: 'hidden',
                          cursor: 'pointer',
                          flexShrink: 0,
                          border: selectedImageIndex === idx ? '2px solid #6366f1' : '1px solid rgba(255, 255, 255, 0.1)',
                          opacity: selectedImageIndex === idx ? 1 : 0.6
                        }}
                      >
                        <img
                          src={resolveImageUrl(img.ImageURL)}
                          alt=""
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Post summary & Price */}
            <div>
              <h2 style={{ fontSize: '1.35rem', fontWeight: 800, color: '#fff', marginBottom: '0.6rem', lineHeight: 1.3 }}>
                {post.Title}
              </h2>

              <div style={{
                backgroundColor: 'rgba(15, 23, 42, 0.7)',
                padding: '0.85rem 1rem',
                borderRadius: '10px',
                border: '1px solid rgba(255, 255, 255, 0.06)',
                marginBottom: '1rem'
              }}>
                <div style={{ fontSize: '0.8rem', color: '#94a3b8' }}>Mức giá đề xuất:</div>
                <div style={{
                  fontSize: '1.6rem',
                  fontWeight: 800,
                  color: post.Price ? '#10b981' : '#38bdf8',
                  letterSpacing: '-0.5px'
                }}>
                  {formatPrice(post.Price)}
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.875rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#cbd5e1' }}>
                  <Tag size={16} className="text-primary" />
                  <span>Danh mục: <strong style={{ color: '#fff' }}>{post.CategoryName}</strong></span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#cbd5e1' }}>
                  <MapPin size={16} className="text-amber" />
                  <span>Địa điểm: <strong style={{ color: '#fff' }}>{post.LocationName ? `${post.LocationName} (${post.Building || 'Khu vực trường'})` : 'Toàn trường'}</strong></span>
                </div>

                {post.DeliveryDeadline && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#fbbf24' }}>
                    <Clock size={16} />
                    <span>Hạn hoàn tất / giao dịch: <strong>{new Date(post.DeliveryDeadline).toLocaleString('vi-VN')}</strong></span>
                  </div>
                )}

                {post.PostExpiryDate && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#94a3b8' }}>
                    <Calendar size={16} />
                    <span>Hạn hiển thị tin: <strong>{new Date(post.PostExpiryDate).toLocaleDateString('vi-VN')}</strong></span>
                  </div>
                )}

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#64748b' }}>
                  <Eye size={16} />
                  <span>Lượt xem: <strong>{post.ViewCount || 0}</strong> lượt | Đăng lúc: {new Date(post.CreatedAt).toLocaleDateString('vi-VN')}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Mô tả chi tiết */}
          <div style={{
            backgroundColor: 'rgba(30, 41, 59, 0.5)',
            padding: '1rem',
            borderRadius: '12px',
            border: '1px solid rgba(255, 255, 255, 0.06)',
            marginBottom: '1.25rem'
          }}>
            <h4 style={{ fontSize: '0.9rem', fontWeight: 700, color: '#f8fafc', marginBottom: '0.5rem' }}>
              📝 Mô tả chi tiết
            </h4>
            <p style={{ color: '#cbd5e1', fontSize: '0.9rem', whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>
              {post.Description || 'Không có mô tả chi tiết thêm.'}
            </p>
          </div>

          {/* Người đăng & Người nhận việc / Hỗ trợ */}
          <div style={{ display: 'grid', gridTemplateColumns: post.AssignedToUserID ? '1fr 1fr' : '1fr', gap: '1rem', marginBottom: '1.25rem' }}>
            {/* Người đăng */}
            <div style={{
              backgroundColor: 'rgba(15, 23, 42, 0.6)',
              padding: '0.85rem 1rem',
              borderRadius: '10px',
              border: '1px solid rgba(255, 255, 255, 0.08)'
            }}>
              <div style={{ fontSize: '0.75rem', color: '#94a3b8', textTransform: 'uppercase', fontWeight: 700 }}>
                👤 Người đăng tin (Sinh viên)
              </div>
              <div style={{ fontSize: '1rem', fontWeight: 700, color: '#fff', marginTop: '2px' }}>
                {post.UserName}
              </div>
              <div style={{ fontSize: '0.8rem', color: '#38bdf8' }}>
                {post.StudentCode ? `Mã SV: ${post.StudentCode}` : ''} {post.ClassName ? `• Lớp: ${post.ClassName}` : ''}
              </div>

              {/* Nút liên hệ */}
              <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem', flexWrap: 'wrap' }}>
                {currentUser && !isAuthor && (
                  <button className="btn btn-emerald btn-sm" onClick={() => onOpenChat(post.UserID, post.UserName || 'Người đăng')}>
                    <MessageSquare size={14} /> Nhắn tin
                  </button>
                )}
                {effectivePhone && (
                  <a
                    href={`tel:${effectivePhone}`}
                    className="btn btn-secondary btn-sm"
                    style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                  >
                    <Phone size={14} /> Gọi: {effectivePhone}
                  </a>
                )}
                {effectiveZalo && (
                  <a
                    href={effectiveZalo.startsWith('http') ? effectiveZalo : `https://zalo.me/${effectiveZalo.replace(/[^0-9]/g, '')}`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-primary btn-sm"
                    style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px', backgroundColor: '#0284c7' }}
                  >
                    <MessageSquare size={14} /> Nhắn Zalo
                  </a>
                )}
              </div>
            </div>

            {/* Người nhận việc nếu có */}
            {post.AssignedToUserID && (
              <div style={{
                backgroundColor: 'rgba(99, 102, 241, 0.1)',
                padding: '0.85rem 1rem',
                borderRadius: '10px',
                border: '1px solid rgba(99, 102, 241, 0.3)'
              }}>
                <div style={{ fontSize: '0.75rem', color: '#818cf8', textTransform: 'uppercase', fontWeight: 700 }}>
                  🤝 Sinh viên đang giao dịch
                </div>
                <div style={{ fontSize: '1rem', fontWeight: 700, color: '#fff', marginTop: '2px' }}>
                  {post.AssignedUserName}
                </div>
                {post.AssignedUserPhone && (
                  <div style={{ fontSize: '0.8rem', color: '#cbd5e1' }}>
                    SĐT: {post.AssignedUserPhone}
                  </div>
                )}
                {post.AcceptedAt && (
                  <div style={{ fontSize: '0.75rem', color: '#94a3b8', marginTop: '2px' }}>
                    Thời gian nhận: {new Date(post.AcceptedAt).toLocaleString('vi-VN')}
                  </div>
                )}
                <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem', flexWrap: 'wrap' }}>
                  {isAuthor && (
                    <button
                      className="btn btn-emerald btn-sm"
                      onClick={() => onOpenChat(post.AssignedToUserID!, post.AssignedUserName || 'Người nhận việc')}
                    >
                      <MessageSquare size={14} /> Nhắn tin
                    </button>
                  )}
                  {(isAssigned || isAuthor) && post.Status === 'IN_PROGRESS' && (
                    <button
                      className="btn btn-secondary btn-sm"
                      style={{ color: '#f87171' }}
                      onClick={handleCancelAssign}
                      disabled={actionLoading}
                    >
                      {isAssigned ? 'Hủy tham gia giao dịch' : 'Hủy người nhận này'}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Dải hành động giao dịch / việc vặt */}
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '0.85rem 1rem',
            borderRadius: '10px',
            backgroundColor: 'rgba(30, 41, 59, 0.4)',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            marginBottom: '1.25rem',
            flexWrap: 'wrap',
            gap: '0.75rem'
          }}>
            <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
              {/* Nút nhận việc / hỗ trợ nếu bài đang APPROVED và chưa có ai nhận */}
              {!post.AssignedToUserID && post.Status === 'APPROVED' && !isAuthor && (
                <button
                  className="btn btn-emerald btn-sm"
                  onClick={handleAssign}
                  disabled={actionLoading}
                >
                  <CheckCircle size={15} /> Nhận giao hàng
                </button>
              )}

              {/* Đánh dấu đã hoàn thành: cần có người nhận, hoặc là bài bán đồ. Bài chưa ai nhận thì người đăng dùng "Ẩn bài" */}
              {(isAuthor || isAdminOrStaff) && (post.Status === 'IN_PROGRESS' || (post.Status === 'APPROVED' && (!isAuthor || post.PostType === 'SELL'))) && (
                <button
                  className="btn btn-primary btn-sm"
                  onClick={handleCompleteTransaction}
                  disabled={actionLoading}
                >
                  <CheckCircle size={15} /> Đánh dấu đã hoàn thành
                </button>
              )}
              {authorActions}
            </div>

            {/* Báo cáo vi phạm */}
            <button
              className="btn btn-secondary btn-sm"
              style={{ color: '#f43f5e' }}
              onClick={() => onOpenReport(post)}
            >
              <AlertTriangle size={14} /> Báo cáo vi phạm
            </button>
          </div>

          {/* Khu vực bình luận & Hỏi đáp */}
          <div style={{
            backgroundColor: 'rgba(15, 23, 42, 0.5)',
            padding: '1rem',
            borderRadius: '12px',
            border: '1px solid rgba(255, 255, 255, 0.08)'
          }}>
            <h4 style={{ fontSize: '0.95rem', fontWeight: 700, color: '#f8fafc', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <MessageSquare size={16} className="text-primary" />
              <span>Bình luận & Trao đổi ({post.Comments?.length || 0})</span>
            </h4>

            {/* Danh sách bình luận */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginBottom: '1rem', maxHeight: '200px', overflowY: 'auto' }}>
              {post.Comments && post.Comments.length > 0 ? (
                post.Comments.map((c) => {
                  const isCommentOwner = currentUser && currentUser.UserID === c.UserID;
                  return (
                    <div
                      key={c.CommentID}
                      style={{
                        padding: '0.65rem 0.85rem',
                        borderRadius: '8px',
                        backgroundColor: 'rgba(30, 41, 59, 0.8)',
                        border: '1px solid rgba(255, 255, 255, 0.06)'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                        <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#38bdf8' }}>
                          {c.UserName} {c.StudentCode ? `[${c.StudentCode}]` : ''}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <span style={{ fontSize: '0.7rem', color: '#64748b' }}>
                            {new Date(c.CreatedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} • {new Date(c.CreatedAt).toLocaleDateString('vi-VN')}
                          </span>
                          {(isCommentOwner || isAdminOrStaff) && (
                            <button
                              onClick={() => onDeleteComment(post.PostID, c.CommentID)}
                              title="Xóa bình luận"
                              style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 2 }}
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      </div>
                      <div style={{ fontSize: '0.85rem', color: '#f1f5f9', whiteSpace: 'pre-wrap' }}>
                        {c.CommentText}
                      </div>
                    </div>
                  );
                })
              ) : (
                <div style={{ color: '#64748b', fontSize: '0.85rem', textAlign: 'center', padding: '1rem 0' }}>
                  Chưa có bình luận nào. Hãy là người đầu tiên đặt câu hỏi!
                </div>
              )}
            </div>

            {/* Input thêm bình luận */}
            <form onSubmit={handleCommentSubmit} style={{ display: 'flex', gap: '0.5rem' }}>
              <input
                type="text"
                className="form-control"
                style={{ flex: 1 }}
                placeholder={currentUser ? 'Viết câu hỏi hoặc trao đổi với người đăng...' : 'Đăng nhập để bình luận...'}
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                disabled={isSubmittingComment}
              />
              <button
                type="submit"
                className="btn btn-primary"
                disabled={isSubmittingComment || !newComment.trim()}
              >
                <Send size={16} /> {isSubmittingComment ? 'Gửi...' : 'Gửi'}
              </button>
            </form>
          </div>
        </div>

        {!inline && (
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Đóng
            </button>
          </div>
        )}
      </div>
  );

  if (inline) return content;
  return <div className="modal-overlay">{content}</div>;
};
