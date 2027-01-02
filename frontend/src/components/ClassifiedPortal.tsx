import React, { useEffect, useRef, useState } from 'react';
import { POST_TYPE_META, getPostStatusLabel } from '../classifiedMeta';
import { apiFetch, resolveImageUrl } from '../api';
import {
  Search,
  PlusCircle,
  Tag,
  MapPin,
  Calendar,
  Clock,
  MessageSquare,
  Eye,
  EyeOff,
  Trash2,
  Phone,
  Handshake,
  CheckCircle,
  AlertCircle,
  Layers,
  Sparkles,
  ShoppingBag,
  Home,
  Users as UsersIcon,
  HelpCircle
} from 'lucide-react';
import {
  ClassifiedPost,
  ClassifiedCategory,
  Location,
  User,
  ClassifiedPostType
} from '../types';
import { Pagination, useGridColumns, usePagination } from './Pagination';
import { CreateClassifiedModal } from './CreateClassifiedModal';
import { ClassifiedDetailModal } from './ClassifiedDetailModal';
import { ReportViolationModal } from './ReportViolationModal';

const CARD_ROWS_PER_PAGE = 2;

interface ClassifiedPortalProps {
  posts: ClassifiedPost[];
  categories: ClassifiedCategory[];
  locations: Location[];
  currentUser: User | null;
  onOpenAuth: () => void;
  onCreatePost: (data: any) => Promise<boolean>;
  onAssignPost: (postId: number) => Promise<unknown> | void;
  onCancelAssignPost: (postId: number) => Promise<unknown> | void;
  onUpdateStatus: (postId: number, status: string) => Promise<boolean>;
  onDeletePost: (postId: number) => Promise<boolean>;
  onAddComment: (postId: number, commentText: string) => Promise<unknown> | void;
  onDeleteComment: (postId: number, commentId: number) => Promise<unknown> | void;
  onReportPost: (postId: number, data: { reason: string; detailedReason: string }) => Promise<unknown> | void;
  onRefreshData?: () => void;
  postToOpen: number | null; // đơn cần mở ngay khi bấm từ thông báo
  onPostOpened: () => void;
  onOpenChat: (userId: number, userName: string) => void;
}

export const ClassifiedPortal: React.FC<ClassifiedPortalProps> = ({
  posts,
  categories,
  locations,
  currentUser,
  onOpenAuth,
  onCreatePost,
  onAssignPost,
  onCancelAssignPost,
  onUpdateStatus,
  onDeletePost,
  onAddComment,
  onDeleteComment,
  onReportPost,
  onRefreshData,
  postToOpen,
  onPostOpened,
  onOpenChat
}) => {
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedLocation, setSelectedLocation] = useState<string>('ALL');
  const [selectedStatus, setSelectedStatus] = useState<string>('ACTIVE_ONLY');

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedDetailPost, setSelectedDetailPost] = useState<ClassifiedPost | null>(null);
  const [reportingPost, setReportingPost] = useState<ClassifiedPost | null>(null);

  useEffect(() => {
    if (!postToOpen) return;
    onPostOpened();
    apiFetch(`/classified-posts/${postToOpen}`)
      .then(async (res) => {
        if (res.ok) setSelectedDetailPost(await res.json());
        else alert('Đơn này không còn xem được.');
      })
      .catch(() => alert('Không kết nối được tới máy chủ. Vui lòng thử lại.'));
  }, [postToOpen]);

  // Chi tiết luôn mở từ đầu trang; quay lại thì về đúng chỗ đang xem trong danh sách.
  const listScroll = useRef(0);
  const openPostId = selectedDetailPost?.PostID;
  useEffect(() => {
    window.scrollTo({ top: openPostId ? 0 : listScroll.current, behavior: 'instant' });
  }, [openPostId]);

  // Vừa đăng nhập khi đang xem chi tiết: tải lại để thấy thông tin liên hệ.
  useEffect(() => {
    if (currentUser && selectedDetailPost) handleOpenDetail(selectedDetailPost);
  }, [currentUser?.UserID]);

  const requireAuthAction = (action: () => void) => {
    if (!currentUser) {
      onOpenAuth();
    } else {
      action();
    }
  };

  // Filter posts
  const filteredPosts = posts.filter((p) => {
    const matchesSearch =
      p.Title.toLowerCase().includes(search.toLowerCase()) ||
      (p.Description && p.Description.toLowerCase().includes(search.toLowerCase())) ||
      (p.UserName && p.UserName.toLowerCase().includes(search.toLowerCase())) ||
      (p.CategoryName && p.CategoryName.toLowerCase().includes(search.toLowerCase()));

    const matchesCategory = selectedCategory === 'ALL' || p.ClassifiedCategoryID === parseInt(selectedCategory);
    const matchesLocation = selectedLocation === 'ALL' || p.LocationID === parseInt(selectedLocation);

    let matchesStatus = true;
    if (selectedStatus === 'ACTIVE_ONLY') {
      // Bài của mình đang chờ duyệt vẫn hiện để người đăng biết đã gửi thành công.
      matchesStatus = p.Status === 'APPROVED' || p.Status === 'IN_PROGRESS' || (p.Status === 'PENDING' && p.UserID === currentUser?.UserID);
    } else if (selectedStatus === 'IN_PROGRESS') {
      matchesStatus = p.Status === 'IN_PROGRESS';
    } else if (selectedStatus === 'MY_POSTS') {
      matchesStatus = currentUser ? p.UserID === currentUser.UserID : false;
    } else if (selectedStatus === 'SOLD_EXPIRED') {
      matchesStatus = p.Status === 'SOLD' || p.Status === 'EXPIRED' || p.Status === 'CLOSED';
    }

    return matchesSearch && matchesCategory && matchesLocation && matchesStatus;
  });

  const { gridRef, columns, scrollToGrid } = useGridColumns();
  const { rows: pagePosts, pager } = usePagination(
    filteredPosts,
    columns * CARD_ROWS_PER_PAGE,
    `${search}|${selectedCategory}|${selectedLocation}|${selectedStatus}`
  );

  const postTypeMeta = POST_TYPE_META;

  const formatPrice = (price?: number | null) => {
    if (price === null || price === undefined || price === 0) {
      return 'Thỏa thuận / Miễn phí';
    }
    return `${Number(price).toLocaleString('vi-VN')} ₫`;
  };

  // Open detail with fresh reference
  const handleOpenDetail = (post: ClassifiedPost) => {
    if (!selectedDetailPost) listScroll.current = window.scrollY;
    setSelectedDetailPost(post);
    // Danh sách không kèm bình luận và đủ ảnh nên tải thêm chi tiết.
    apiFetch(`/classified-posts/${post.PostID}`)
      .then(async (res) => {
        if (!res.ok) return;
        const detail = await res.json();
        setSelectedDetailPost((current) => (current?.PostID === post.PostID ? detail : current));
      })
      .catch((err) => console.error(err));
  };

  const handleHidePost = async (post: ClassifiedPost) => {
    if (!window.confirm(`Ẩn bài "${post.Title}"? Người khác sẽ không thấy bài nữa. Bạn xem lại trong "Đơn do tôi đăng"; muốn hiện lại thì bài cần được duyệt lại.`)) return;
    if (await onUpdateStatus(post.PostID, 'CLOSED')) setSelectedDetailPost(null);
  };

  const handleRelistPost = async (post: ClassifiedPost) => {
    if (!window.confirm(`Hiện lại bài "${post.Title}"? Bài sẽ hiển thị sau khi được duyệt.`)) return;
    if (await onUpdateStatus(post.PostID, 'PENDING')) setSelectedDetailPost(null);
  };

  const handleDeletePost = async (post: ClassifiedPost) => {
    if (!window.confirm(`Xóa hẳn bài "${post.Title}" cùng ảnh và bình luận? Việc này không hoàn tác được.`)) return;
    if (await onDeletePost(post.PostID)) setSelectedDetailPost(null);
  };

  // Nút dành cho người đăng, dùng chung cho thẻ bài và trang chi tiết.
  const renderAuthorActions = (post: ClassifiedPost) => {
    if (!currentUser || post.UserID !== currentUser.UserID || post.AssignedToUserID) return null;
    return (
      <>
        {['PENDING', 'APPROVED'].includes(post.Status) && (
          <button className="btn btn-secondary btn-sm" onClick={() => handleHidePost(post)}>
            <EyeOff size={14} /> Ẩn bài
          </button>
        )}
        {post.Status === 'CLOSED' && (
          <button className="btn btn-secondary btn-sm" onClick={() => handleRelistPost(post)}>
            <Eye size={14} /> Hiện lại
          </button>
        )}
        <button className="btn btn-secondary btn-sm" style={{ color: '#f87171' }} onClick={() => handleDeletePost(post)}>
          <Trash2 size={14} /> Xóa bài
        </button>
      </>
    );
  };

  return (
    <div className="page-container">
      {selectedDetailPost ? (
        <ClassifiedDetailModal
          inline={true}
          post={selectedDetailPost}
          currentUser={currentUser}
          onClose={() => setSelectedDetailPost(null)}
          authorActions={renderAuthorActions(selectedDetailPost)}
          onOpenAuth={onOpenAuth}
          onOpenChat={onOpenChat}
          onAssignPost={async (id) => {
            await onAssignPost(id);
            if (onRefreshData) onRefreshData();
            setSelectedDetailPost(null);
          }}
          onCancelAssignPost={async (id) => {
            await onCancelAssignPost(id);
            if (onRefreshData) onRefreshData();
            setSelectedDetailPost(null);
          }}
          onUpdateStatus={async (id, status) => {
            await onUpdateStatus(id, status);
            if (onRefreshData) onRefreshData();
            setSelectedDetailPost(null);
          }}
          onAddComment={async (id, commentText) => {
            await onAddComment(id, commentText);
            try {
              const res = await apiFetch(`/classified-posts/${id}`);
              if (res.ok) {
                const refreshed = await res.json();
                setSelectedDetailPost(refreshed);
              }
            } catch (err) {
              console.error(err);
            }
          }}
          onDeleteComment={async (postId, commentId) => {
            await onDeleteComment(postId, commentId);
            try {
              const res = await apiFetch(`/classified-posts/${postId}`);
              if (res.ok) {
                const refreshed = await res.json();
                setSelectedDetailPost(refreshed);
              }
            } catch (err) {
              console.error(err);
            }
          }}
          onOpenReport={(post) => {
            setReportingPost(post);
          }}
        />
      ) : (
        <>
      {/* Hero Banner */}
      <div className="hero-banner" style={{ background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.2) 0%, rgba(16, 185, 129, 0.15) 100%)' }}>
        <div className="hero-content">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
            <span style={{
              backgroundColor: 'rgba(99, 102, 241, 0.3)',
              color: '#a5b4fc',
              padding: '0.2rem 0.6rem',
              borderRadius: '20px',
              fontSize: '0.75rem',
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.5px'
            }}>
              Giao vặt giữa sinh viên
            </span>
          </div>
          <h1>Chợ Giao Việc Sinh Viên</h1>
          <p>
            Hệ thống nhờ người giao việc, chạy vặt trong trường.
          </p>
        </div>
        <div className="hero-actions">
          <button
            className="btn btn-primary"
            onClick={() => requireAuthAction(() => setShowCreateModal(true))}
            style={{ boxShadow: '0 4px 15px rgba(99, 102, 241, 0.4)' }}
          >
            <PlusCircle size={18} /> Tạo Đơn Nhờ Giao Việc
          </button>
        </div>
      </div>

      {/* Filter Card */}
      <div className="filter-card">
        <div className="search-input-group">
          <Search size={18} />
          <input
            type="text"
            className="search-input"
            placeholder="Tìm thông tin giao việc hoặc người đăng..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <select
          className="select-filter"
          value={selectedCategory}
          onChange={(e) => setSelectedCategory(e.target.value)}
        >
          <option value="ALL">📦 Tất cả danh mục</option>
          {categories.map((c) => (
            <option key={c.ClassifiedCategoryID} value={c.ClassifiedCategoryID}>
              {c.CategoryName}
            </option>
          ))}
        </select>

        <select
          className="select-filter"
          value={selectedLocation}
          onChange={(e) => setSelectedLocation(e.target.value)}
        >
          <option value="ALL">📍 Tất cả khu vực / Tòa nhà</option>
          {locations.map((l) => (
            <option key={l.LocationID} value={l.LocationID}>
              {l.LocationName} {l.Building ? `(${l.Building})` : ''}
            </option>
          ))}
        </select>

        <select
          className="select-filter"
          value={selectedStatus}
          onChange={(e) => setSelectedStatus(e.target.value)}
        >
          <option value="ACTIVE_ONLY">⚡ Đang mở & đang thực hiện</option>
          <option value="ALL">📋 Tất cả trạng thái</option>
          <option value="IN_PROGRESS">🤝 Đang thực hiện</option>
          {currentUser && <option value="MY_POSTS">👤 Đơn do tôi đăng</option>}
          {currentUser && <option value="SOLD_EXPIRED">⏳ Đã kết thúc / Đã ẩn</option>}
        </select>
      </div>

      {/* Kết quả đếm & Danh sách bài */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
        <div style={{ color: '#94a3b8', fontSize: '0.9rem' }}>
          Hiển thị <strong>{filteredPosts.length}</strong> công việc giao vặt
        </div>
      </div>

      {/* Grid Posts */}
      {filteredPosts.length === 0 ? (
        <div className="empty-state-card" style={{ padding: '3.5rem 1.5rem', textAlign: 'center' }}>
          <ShoppingBag size={48} style={{ color: '#64748b', margin: '0 auto 1rem auto' }} />
          <h3 style={{ fontSize: '1.2rem', fontWeight: 700, color: '#f8fafc', marginBottom: '0.4rem' }}>
            Không tìm thấy đơn giao vặt nào phù hợp
          </h3>
          <p style={{ color: '#94a3b8', fontSize: '0.9rem', maxWidth: '480px', margin: '0 auto 1.5rem auto' }}>
            Hãy thử tìm bằng từ khóa khác hoặc tạo đơn nhờ người giao hàng ngay!
          </p>
          <button
            className="btn btn-primary"
            onClick={() => requireAuthAction(() => setShowCreateModal(true))}
          >
            <PlusCircle size={16} /> Tạo Đơn Nhờ Giao Việc
          </button>
        </div>
      ) : (
        <>
        <div className="cards-grid" ref={gridRef}>
          {pagePosts.map((post) => {
            const typeInfo = postTypeMeta[post.PostType] || { label: post.PostType, icon: '📌', color: '#94a3b8', bg: 'rgba(148, 163, 184, 0.15)' };
            const effectivePhone = post.ContactPhone || post.UserPhone;
            const effectiveZalo = post.ContactZalo || effectivePhone;

            return (
              <div key={post.PostID} className="item-card" style={{ display: 'flex', flexDirection: 'column' }}>
                {/* Image Section */}
                <div className="card-image-wrap" style={{ position: 'relative', height: '190px' }}>
                  {post.ImageURL ? (
                    <img
                      src={resolveImageUrl(post.ImageURL)}
                      alt={post.Title}
                      className="card-image"
                      onError={(e) => {
                        (e.target as HTMLElement).style.display = 'none';
                      }}
                    />
                  ) : (
                    <div style={{
                      width: '100%', height: '100%',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      background: 'radial-gradient(circle, rgba(99, 102, 241, 0.15) 0%, rgba(15, 23, 42, 0.8) 100%)',
                      color: '#6366f1'
                    }}>
                      <ShoppingBag size={48} style={{ opacity: 0.5 }} />
                    </div>
                  )}

                  {/* Badges on Image */}
                  <div style={{ position: 'absolute', top: '10px', left: '10px', display: 'flex', gap: '0.4rem' }}>
                    <span
                      style={{
                        backgroundColor: typeInfo.bg,
                        backdropFilter: 'blur(8px)',
                        color: typeInfo.color,
                        padding: '0.25rem 0.55rem',
                        borderRadius: '6px',
                        fontWeight: 700,
                        fontSize: '0.75rem',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.25rem',
                        boxShadow: '0 2px 6px rgba(0,0,0,0.3)'
                      }}
                    >
                      <span>{typeInfo.icon}</span>
                      <span>{typeInfo.label}</span>
                    </span>
                  </div>

                  <div style={{ position: 'absolute', top: '10px', right: '10px' }}>
                    <span className={`card-badge badge-status-${post.Status.toLowerCase()}`}>
                      {getPostStatusLabel(post)}
                    </span>
                  </div>

                  {post.ImageCount && post.ImageCount > 1 && (
                    <div style={{
                      position: 'absolute',
                      bottom: '8px',
                      right: '8px',
                      backgroundColor: 'rgba(15, 23, 42, 0.8)',
                      color: '#fff',
                      fontSize: '0.7rem',
                      fontWeight: 600,
                      padding: '2px 6px',
                      borderRadius: '4px',
                      backdropFilter: 'blur(4px)'
                    }}>
                      📷 {post.ImageCount} ảnh
                    </div>
                  )}
                </div>

                {/* Card Content */}
                <div className="card-body" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
                  {/* Category & Location */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.4rem', fontSize: '0.75rem' }}>
                    <span className="card-category" style={{ margin: 0 }}>
                      {post.CategoryName}
                    </span>
                    <span style={{ color: '#94a3b8', display: 'flex', alignItems: 'center', gap: '2px', whiteSpace: 'nowrap' }}>
                      <MapPin size={12} className="text-amber" />
                      {post.LocationName ? post.LocationName : 'Toàn trường'}
                    </span>
                  </div>

                  {/* Title */}
                  <h3
                    className="card-title"
                    onClick={() => handleOpenDetail(post)}
                    style={{
                      cursor: 'pointer',
                      fontSize: '1rem',
                      fontWeight: 700,
                      color: '#fff',
                      lineHeight: 1.35,
                      marginBottom: '0.4rem',
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden'
                    }}
                  >
                    {post.Title}
                  </h3>

                  {/* Price */}
                  <div style={{
                    fontSize: '1.15rem',
                    fontWeight: 800,
                    color: post.Price ? '#10b981' : '#38bdf8',
                    marginBottom: '0.6rem'
                  }}>
                    {formatPrice(post.Price)}
                  </div>

                  {/* Deadlines / Limits */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', marginBottom: '0.75rem', fontSize: '0.75rem' }}>
                    {post.DeliveryDeadline && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: '#fbbf24' }}>
                        <Clock size={13} />
                        <span>Hạn hoàn tất: <strong>{new Date(post.DeliveryDeadline).toLocaleDateString('vi-VN')}</strong></span>
                      </div>
                    )}
                    {post.PostExpiryDate && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: '#94a3b8' }}>
                        <Calendar size={13} />
                        <span>Hạn đăng: <strong>{new Date(post.PostExpiryDate).toLocaleDateString('vi-VN')}</strong></span>
                      </div>
                    )}
                  </div>

                  {/* Assignment Status Notice */}
                  {post.AssignedToUserID ? (
                    <div style={{
                      backgroundColor: 'rgba(99, 102, 241, 0.12)',
                      border: '1px solid rgba(99, 102, 241, 0.25)',
                      padding: '0.4rem 0.6rem',
                      borderRadius: '6px',
                      fontSize: '0.75rem',
                      color: '#a5b4fc',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      marginBottom: '0.75rem'
                    }}>
                      <Handshake size={14} />
                      <span>Người nhận việc: <strong>{post.AssignedUserName}</strong></span>
                    </div>
                  ) : null}

                  {/* Seller info & stats footer */}
                  <div style={{
                    marginTop: 'auto',
                    paddingTop: '0.6rem',
                    borderTop: '1px solid rgba(255, 255, 255, 0.06)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: '0.75rem',
                    color: '#94a3b8'
                  }}>
                    <div>
                      👤 <strong style={{ color: '#cbd5e1' }}>{post.UserName}</strong>
                    </div>
                    <div style={{ display: 'flex', gap: '0.6rem' }}>
                      <span title="Lượt xem" style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                        <Eye size={12} /> {post.ViewCount || 0}
                      </span>
                      <span title="Bình luận" style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                        <MessageSquare size={12} /> {post.CommentCount || 0}
                      </span>
                    </div>
                  </div>

                  {/* Action buttons */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '0.4rem', marginTop: '0.75rem' }}>
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => handleOpenDetail(post)}
                      style={{ width: '100%', justifyContent: 'center' }}
                    >
                      <Eye size={14} /> Xem Chi Tiết
                    </button>

                    {effectivePhone && (
                      <a
                        href={`tel:${effectivePhone}`}
                        className="btn btn-secondary btn-sm"
                        title={`Gọi ${effectivePhone}`}
                        style={{ textDecoration: 'none' }}
                      >
                        <Phone size={14} />
                      </a>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.4rem' }}>{renderAuthorActions(post)}</div>
                </div>
              </div>
            );
          })}
        </div>
        <Pagination {...pager} onChange={(p) => { pager.onChange(p); scrollToGrid(); }} />
        </>
      )}

        </>
      )}

      {/* Modals */}
      {showCreateModal && (
        <CreateClassifiedModal
          categories={categories}
          locations={locations}
          onClose={() => setShowCreateModal(false)}
          onSubmit={onCreatePost}
        />
      )}

      {reportingPost && (
        <ReportViolationModal
          postId={reportingPost.PostID}
          postTitle={reportingPost.Title}
          onClose={() => setReportingPost(null)}
          onSubmit={async (data) => {
            await onReportPost(reportingPost.PostID, data);
            setReportingPost(null);
          }}
        />
      )}
    </div>
  );
};
