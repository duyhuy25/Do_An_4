import React, { useEffect, useRef, useState } from 'react';
import { resolveImageUrl } from '../api';
import { Search, PlusCircle, Sparkles, MapPin, Calendar, Award, AlertCircle, Eye, EyeOff, Trash2, Handshake, LogIn, MessageSquare, CheckCircle } from 'lucide-react';
import { Pagination, useGridColumns, usePagination } from './Pagination';
import { LostReport, Item, Category, Location, StorageLocation, MatchSuggestion, Claim, User } from '../types';
import { ReportLostModal } from './ReportLostModal';
import { ReportFoundModal } from './ReportFoundModal';
import { ClaimModal } from './ClaimModal';

// Tin đã xong (đã tìm thấy / đã trao trả) chỉ còn trong mục "Tin của tôi" của người đăng
const DONE_LOST_STATUSES = ['FOUND', 'CLOSED'];
const DONE_ITEM_STATUSES = ['CLAIMED', 'RETURNED', 'EXPIRED', 'DISPOSED'];

// Người nhặt đã ẩn tin: báo nhặt đã đóng nhưng đồ vẫn do họ giữ
const isHiddenItem = (i: Item) => i.Status === 'FOUND' && i.FoundReportStatus === 'CLOSED';

type MyPost = { finished: boolean } & ({ kind: 'lost'; data: LostReport } | { kind: 'item'; data: Item });

const CARD_ROWS_PER_PAGE = 2;
const TABLE_ROWS_PER_PAGE = 3;

interface UserPortalProps {
  lostReports: LostReport[];
  items: Item[];
  categories: Category[];
  locations: Location[];
  storageLocations: StorageLocation[];
  matchSuggestions: MatchSuggestion[];
  claims: Claim[];
  currentUser: User | null;
  onOpenAuth: () => void;
  onAddLostReport: (data: any) => Promise<boolean>;
  onAddFoundReport: (data: any) => Promise<boolean>;
  onSubmitClaim: (data: any) => Promise<boolean>;
  onCancelClaim: (id: number) => void;
  onConfirmReceived: (id: number) => void;
  onCompleteLostReport: (id: number) => void;
  onHandoverItem: (id: number) => void;
  onSetPostHidden: (kind: 'lost' | 'item', id: number, hidden: boolean) => void;
  onDeleteOwnPost: (kind: 'lost' | 'item', id: number) => void;
  detailToOpen: LostFoundDetail | null; // tin cần mở ngay khi bấm từ chat
  onDetailOpened: () => void;
  onOpenChat: (userId: number, userName: string) => void;
}

export type LostFoundDetail = { type: 'lost'; data: LostReport } | { type: 'item'; data: Item };

export const UserPortal: React.FC<UserPortalProps> = ({
  lostReports,
  items,
  categories,
  locations,
  storageLocations,
  matchSuggestions,
  claims,
  currentUser,
  onOpenAuth,
  onAddLostReport,
  onAddFoundReport,
  onSubmitClaim,
  onCancelClaim,
  onConfirmReceived,
  onCompleteLostReport,
  onHandoverItem,
  onSetPostHidden,
  onDeleteOwnPost,
  detailToOpen,
  onDetailOpened,
  onOpenChat
}) => {
  const [activeTab, setActiveTab] = useState<'lost' | 'found' | 'mine' | 'my-claims' | 'matches'>('lost');
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedLocation, setSelectedLocation] = useState<string>('ALL');

  const [showFinished, setShowFinished] = useState(false);
  const [showLostModal, setShowLostModal] = useState(false);
  const [showFoundModal, setShowFoundModal] = useState(false);
  const [claimItem, setClaimItem] = useState<Item | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<{ type: 'lost' | 'item'; data: any } | null>(null);

  // Mở tin được bấm từ thẻ trong chat
  useEffect(() => {
    if (!detailToOpen) return;
    setSelectedDetail(detailToOpen);
    onDetailOpened();
  }, [detailToOpen]);

  // Chỉ đóng form khi gửi thành công, để người dùng không mất nội dung đã nhập.
  // Đang gửi thì bỏ qua các lần bấm thêm để không tạo tin trùng.
  const isSubmitting = useRef(false);
  const submitForm = async (send: () => Promise<boolean>, onSuccess: () => void) => {
    if (isSubmitting.current) return;
    isSubmitting.current = true;
    try {
      if (await send()) onSuccess();
    } finally {
      isSubmitting.current = false;
    }
  };

  const requireAuthAction = (action: () => void) => {
    if (!currentUser) {
      onOpenAuth();
    } else {
      action();
    }
  };

  // Bài báo mất khớp bộ lọc
  const searchedLost = lostReports.filter((r) => {
    const matchesSearch =
      r.Title.toLowerCase().includes(search.toLowerCase()) ||
      (r.Description && r.Description.toLowerCase().includes(search.toLowerCase())) ||
      (r.DistinguishingFeatures && r.DistinguishingFeatures.toLowerCase().includes(search.toLowerCase()));
    const matchesCategory = selectedCategory === 'ALL' || r.CategoryID === parseInt(selectedCategory);
    const matchesLocation = selectedLocation === 'ALL' || r.LocationID === parseInt(selectedLocation);
    return matchesSearch && matchesCategory && matchesLocation;
  });

  const getImageUrl = (url?: string | null) => {
    return resolveImageUrl(url);
  };


  // Vật phẩm đã nhặt khớp bộ lọc
  const searchedItems = items.filter((i) => {
    const matchesSearch =
      i.ItemName.toLowerCase().includes(search.toLowerCase()) ||
      (i.Description && i.Description.toLowerCase().includes(search.toLowerCase())) ||
      (i.IdentifyingFeatures && i.IdentifyingFeatures.toLowerCase().includes(search.toLowerCase())) ||
      (i.TrackingCode && i.TrackingCode.toLowerCase().includes(search.toLowerCase()));
    const matchesCategory = selectedCategory === 'ALL' || i.CategoryID === parseInt(selectedCategory);
    const matchesLocation = selectedLocation === 'ALL' || i.LocationID === parseInt(selectedLocation);
    return matchesSearch && matchesCategory && matchesLocation;
  });

  // Danh sách chung chỉ gồm tin đã duyệt và đang mở
  const filteredLost = searchedLost.filter((r) => r.Status === 'APPROVED');
  const filteredItems = searchedItems.filter(
    (i) => !isHiddenItem(i) && !DONE_ITEM_STATUSES.includes(i.Status) && !['PENDING', 'REJECTED'].includes(i.FoundReportStatus || '')
  );

  // "Tin của tôi": mọi tin do tài khoản đang đăng nhập đăng, kể cả tin chờ duyệt và tin đã xong
  const myPosts: MyPost[] = currentUser
    ? [
        ...searchedLost
          .filter((r) => r.UserID === currentUser.UserID)
          .map((r): MyPost => ({ kind: 'lost', data: r, finished: r.Status === 'REJECTED' || DONE_LOST_STATUSES.includes(r.Status) })),
        ...searchedItems
          .filter((i) => i.FoundByUserID === currentUser.UserID)
          .map((i): MyPost => ({ kind: 'item', data: i, finished: i.FoundReportStatus === 'REJECTED' || isHiddenItem(i) || DONE_ITEM_STATUSES.includes(i.Status) }))
      ].sort((a, b) => new Date(b.data.CreatedAt).getTime() - new Date(a.data.CreatedAt).getTime())
    : [];
  const myOpenPosts = myPosts.filter((p) => !p.finished);
  const myFinishedPosts = myPosts.filter((p) => p.finished);
  const shownMyPosts = showFinished ? myFinishedPosts : myOpenPosts;

  // Phân trang: mỗi trang 2 hàng thẻ, hoặc 3 dòng với danh sách dạng bảng
  const { gridRef, columns, scrollToGrid } = useGridColumns();
  const filterKey = `${search}|${selectedCategory}|${selectedLocation}`;
  const lostPages = usePagination(filteredLost, columns * CARD_ROWS_PER_PAGE, filterKey);
  const itemPages = usePagination(filteredItems, columns * CARD_ROWS_PER_PAGE, filterKey);
  const myPages = usePagination(shownMyPosts, columns * CARD_ROWS_PER_PAGE, `${filterKey}|${showFinished}`);
  const matchPages = usePagination(matchSuggestions, TABLE_ROWS_PER_PAGE);
  const claimPages = usePagination(claims, TABLE_ROWS_PER_PAGE);

  // Nút ẩn / hiện lại / xóa của người đăng, chỉ có trong mục "Tin của tôi"
  const renderOwnerActions = (kind: 'lost' | 'item', id: number, canHide: boolean, canRelist: boolean) => (
    <>
      {canHide && (
        <button className="btn btn-secondary btn-sm" onClick={() => onSetPostHidden(kind, id, true)}>
          <EyeOff size={14} /> Ẩn tin
        </button>
      )}
      {canRelist && (
        <button className="btn btn-secondary btn-sm" onClick={() => onSetPostHidden(kind, id, false)}>
          <Eye size={14} /> Hiện lại
        </button>
      )}
      <button className="btn btn-secondary btn-sm" style={{ color: '#f87171' }} onClick={() => onDeleteOwnPost(kind, id)}>
        <Trash2 size={14} /> Xóa tin
      </button>
    </>
  );

  // mine = true khi thẻ nằm trong mục "Tin của tôi": hiện trạng thái và nút hoàn tất
  const renderLostCard = (report: LostReport, mine = false) => (
    <div key={`lost-${report.LostReportID}`} className="item-card">
      <div className="card-img-wrap">
        <img
          src={getImageUrl(report.ImageURL)}
          alt={report.Title}
          className="card-img"
          onError={(e) => {
            (e.target as HTMLImageElement).src =
              'https://images.unsplash.com/photo-1584438784894-089d6a62b8fa?auto=format&fit=crop&w=600&q=80';
          }}
        />
        {mine && (
          <span className={`card-badge badge-status-${report.Status.toLowerCase()}`}>
            {report.Status === 'APPROVED' ? 'Đã duyệt' : report.Status === 'PENDING' ? 'Chờ duyệt' : report.Status === 'REJECTED' ? 'Bị từ chối' : report.Status === 'FOUND' ? '✅ Đã tìm thấy' : report.Status === 'CLOSED' ? 'Đã ẩn' : report.Status}
          </span>
        )}
      </div>

      <div className="card-body">
        <span className="card-category">{report.CategoryName}</span>
        <h3 className="card-title">{report.Title}</h3>
        <p className="card-desc">{report.Description || 'Không có mô tả thêm'}</p>

        <div className="card-meta">
          <div className="card-meta-item">
            <MapPin size={14} /> Vị trí: <strong style={{ color: '#f8fafc' }}>{report.LocationName}</strong>
          </div>
          <div className="card-meta-item">
            <Calendar size={14} /> Mất ngày: {new Date(report.LostDate).toLocaleDateString('vi-VN')}
          </div>
          {report.RewardAmount && report.RewardAmount > 0 ? (
            <div className="card-meta-item text-amber" style={{ fontWeight: 700 }}>
              <Award size={14} /> Hậu tạ: {report.RewardAmount.toLocaleString('vi-VN')} VNĐ
            </div>
          ) : null}
        </div>
      </div>

      <div className="card-footer">
        <span style={{ fontSize: '0.8rem', color: '#94a3b8' }}>Người đăng: {currentUser?.UserID === report.UserID ? 'Bạn' : report.UserName}</span>
        <button
          className="btn btn-secondary btn-sm"
          onClick={() => setSelectedDetail({ type: 'lost', data: report })}
        >
          <Eye size={14} /> Chi tiết
        </button>
        {mine && report.Status === 'APPROVED' && (
          <button className="btn btn-emerald btn-sm" onClick={() => onCompleteLostReport(report.LostReportID)} title="Ẩn tin vì bạn đã nhận lại được đồ">
            <CheckCircle size={14} /> Đã nhận lại đồ
          </button>
        )}
        {mine && renderOwnerActions('lost', report.LostReportID, ['PENDING', 'APPROVED'].includes(report.Status), report.Status === 'CLOSED')}
      </div>
    </div>
  );

  const renderItemCard = (item: Item, mine = false) => (
    <div key={`item-${item.ItemID}`} className="item-card">
      <div className="card-img-wrap">
        <img
          src={getImageUrl(item.ImageURL)}
          alt={item.ItemName}
          className="card-img"
          onError={(e) => {
            (e.target as HTMLImageElement).src =
              'https://images.unsplash.com/photo-1584438784894-089d6a62b8fa?auto=format&fit=crop&w=600&q=80';
          }}
        />
        <span className={`card-badge badge-status-${item.Status.toLowerCase()}`}>
          {isHiddenItem(item) ? 'Đã ẩn' : item.AwaitingHandover ? '🤝 Chờ chủ xác nhận' : item.Status === 'STORED' ? '🏢 Đang lưu kho' : item.Status === 'FOUND' ? '👤 Người nhặt giữ' : item.Status === 'RETURNED' || item.Status === 'CLAIMED' ? '✅ Đã trao trả' : item.Status === 'RECEIVED' ? '📥 Kho đã nhận' : item.Status === 'VERIFYING' ? '🔎 Đang xác minh' : 'Đã đóng'}
        </span>
      </div>

      <div className="card-body">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="card-category">{item.CategoryName}</span>
          <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#38bdf8' }}>{item.TrackingCode}</span>
        </div>
        <h3 className="card-title">{item.ItemName}</h3>
        <p className="card-desc">{item.Description || (item.Status === 'FOUND' ? 'Người tìm thấy đang tạm cất giữ' : 'Đang lưu trữ tại kho quản lý')}</p>

        <div className="card-meta">
          <div className="card-meta-item">
            <MapPin size={14} /> Nơi nhặt: <strong style={{ color: '#f8fafc' }}>{item.LocationName || 'Chưa rõ'}</strong>
          </div>
          {item.Status === 'FOUND' ? (
            <div className="card-meta-item">
              👤 Người nhặt giữ: <strong style={{ color: '#fbbf24' }}>{item.FinderName || 'Sinh viên'}</strong>
            </div>
          ) : (
            <div className="card-meta-item">
              🏢 Lưu giữ tại: <strong style={{ color: '#a5b4fc' }}>{item.StorageName || 'Kho bảo vệ'}</strong>
            </div>
          )}
          <div className="card-meta-item">
            <Calendar size={14} /> Nhặt ngày: {new Date(item.FoundDate).toLocaleDateString('vi-VN')}
          </div>
        </div>
      </div>

      <div className="card-footer">
        <button
          className="btn btn-secondary btn-sm"
          onClick={() => setSelectedDetail({ type: 'item', data: item })}
        >
          <Eye size={14} /> Xem Chi Tiết
        </button>
        {item.Status === 'FOUND' && item.FoundByUserID && currentUser && currentUser.UserID !== item.FoundByUserID && (
          <button
            className="btn btn-emerald btn-sm"
            onClick={() => {
              onOpenChat(item.FoundByUserID!, item.FinderName || 'Người nhặt đồ');
            }}
            title="Nhắn tin với người nhặt đồ"
          >
            <MessageSquare size={14} /> Nhắn Tin
          </button>
        )}
        {mine && item.Status === 'FOUND' && item.FoundReportStatus === 'APPROVED' && !item.AwaitingHandover && (
          <button className="btn btn-emerald btn-sm" onClick={() => onHandoverItem(item.ItemID)} title="Ẩn tin vì bạn đã trả đồ cho chủ">
            <CheckCircle size={14} /> Đã trả đồ
          </button>
        )}
        {mine && !item.AwaitingHandover && (item.Status === 'FOUND' || item.FoundReportStatus === 'REJECTED') &&
          renderOwnerActions('item', item.ItemID, ['PENDING', 'APPROVED'].includes(item.FoundReportStatus || ''), isHiddenItem(item))}
        {DONE_ITEM_STATUSES.includes(item.Status) ? (
          <span style={{ fontSize: '0.8rem', color: '#10b981', fontWeight: 700 }}>{item.Status === 'RETURNED' || item.Status === 'CLAIMED' ? 'Đã trao trả' : 'Đã đóng'}</span>
        ) : currentUser && item.FoundByUserID === currentUser.UserID ? (
          <span style={{ fontSize: '0.8rem', color: '#94a3b8', fontWeight: 700 }}>
            {item.FoundReportStatus === 'PENDING' ? 'Tin của bạn đang chờ duyệt' : item.FoundReportStatus === 'REJECTED' ? 'Tin của bạn bị từ chối' : isHiddenItem(item) ? 'Bạn đã ẩn tin này' : item.AwaitingHandover ? 'Chờ chủ đồ xác nhận đã nhận' : 'Bạn là người nhặt'}
          </span>
        ) : claims.some((c) => c.ItemID === item.ItemID && c.UserID === currentUser?.UserID && c.AwaitingHandover) ? (
          <button className="btn btn-primary btn-sm" onClick={() => setActiveTab('my-claims')}>
            <CheckCircle size={14} /> Xác nhận đã nhận
          </button>
        ) : claims.some((c) => c.ItemID === item.ItemID && (c.Status === 'PENDING' || c.Status === 'VERIFYING')) ? (
          <span style={{ fontSize: '0.8rem', color: '#fbbf24', fontWeight: 700 }}>Đã gửi yêu cầu, chờ xác minh</span>
        ) : (
          <button
            className="btn btn-primary btn-sm"
            onClick={() => requireAuthAction(() => setClaimItem(item))}
          >
            <Handshake size={14} /> Xin Nhận Lại
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="page-container">
      {/* Phần banner */}
      <div className="hero-banner">
        <div className="hero-content">
          <h1>Hệ Thống Tìm & Báo Đồ Thất Lạc Trường Học</h1>
          <p>
            Tra cứu nhanh chóng đồ dùng bị thất lạc, khai báo đồ nhặt được hoặc gửi yêu cầu nhận lại tài sản lưu giữ tại kho của trường.
          </p>
        </div>
        <div className="hero-actions">
          <button
            className="btn btn-primary"
            onClick={() => requireAuthAction(() => setShowLostModal(true))}
          >
            <PlusCircle size={18} /> Đăng Tin Báo Mất Đồ
          </button>
          <button
            className="btn btn-emerald"
            onClick={() => requireAuthAction(() => setShowFoundModal(true))}
          >
            <Handshake size={18} /> Báo Nhặt Đồ Thất Lạc
          </button>
        </div>
      </div>

      {/* Thẻ lọc */}
      <div className="filter-card">
        <div className="search-input-group">
          <Search size={18} />
          <input
            type="text"
            className="search-input"
            placeholder="Tìm theo tên món đồ, đặc điểm nhận dạng, mã tracking..."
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
            <option key={c.CategoryID} value={c.CategoryID}>
              {c.CategoryName}
            </option>
          ))}
        </select>

        <select
          className="select-filter"
          value={selectedLocation}
          onChange={(e) => setSelectedLocation(e.target.value)}
        >
          <option value="ALL">📍 Tất cả địa điểm</option>
          {locations.map((l) => (
            <option key={l.LocationID} value={l.LocationID}>
              {l.LocationName} ({l.Building})
            </option>
          ))}
        </select>
      </div>

      {/* Thanh điều hướng tab */}
      <div className="tabs-header">
        <button
          className={`tab-item ${activeTab === 'lost' ? 'active' : ''}`}
          onClick={() => setActiveTab('lost')}
        >
          <span>📢 Đồ Cần Tìm</span>
          <span className="badge-count">{filteredLost.length}</span>
        </button>

        <button
          className={`tab-item ${activeTab === 'found' ? 'active' : ''}`}
          onClick={() => setActiveTab('found')}
        >
          <span>📦 Đồ Đã Nhặt</span>
          <span className="badge-count">{filteredItems.length}</span>
        </button>

        <button
          className={`tab-item ${activeTab === 'mine' ? 'active' : ''}`}
          onClick={() => setActiveTab('mine')}
        >
          <span>👤 Tin Của Tôi</span>
          <span className="badge-count">{myPosts.length}</span>
        </button>

        <button
          className={`tab-item ${activeTab === 'matches' ? 'active' : ''}`}
          onClick={() => setActiveTab('matches')}
        >
          <Sparkles size={16} className="text-amber" />
          <span>Gợi Ý Trùng Khớp</span>
          <span className="badge-count badge-amber">{matchSuggestions.length}</span>
        </button>

        <button
          className={`tab-item ${activeTab === 'my-claims' ? 'active' : ''}`}
          onClick={() => setActiveTab('my-claims')}
        >
          <span>📋 Yêu Cầu Nhận Đồ</span>
          <span className="badge-count">{claims.length}</span>
        </button>
      </div>

      {/* TAB 1: BÁO MẤT */}
      {activeTab === 'lost' && (
        <>
          {filteredLost.length === 0 ? (
            <div className="empty-state">
              <AlertCircle size={48} />
              <h3>Chưa có tin báo mất nào phù hợp</h3>
              <p>Thử thay đổi từ khóa tìm kiếm hoặc chọn danh mục khác.</p>
            </div>
          ) : (
            <>
            <div className="cards-grid" ref={gridRef}>
              {lostPages.rows.map((report) => renderLostCard(report))}
            </div>
            <Pagination {...lostPages.pager} onChange={(p) => { lostPages.pager.onChange(p); scrollToGrid(); }} />
            </>
          )}
        </>
      )}

      {/* TAB 2: ĐỒ ĐÃ NHẶT & LƯU KHO */}
      {activeTab === 'found' && (
        <>
          {filteredItems.length === 0 ? (
            <div className="empty-state">
              <AlertCircle size={48} />
              <h3>Không tìm thấy vật phẩm nhặt được</h3>
              <p>Hiện chưa có thông tin món đồ lưu kho khớp với tìm kiếm.</p>
            </div>
          ) : (
            <>
            <div className="cards-grid" ref={gridRef}>
              {itemPages.rows.map((item) => renderItemCard(item))}
            </div>
            <Pagination {...itemPages.pager} onChange={(p) => { itemPages.pager.onChange(p); scrollToGrid(); }} />
            </>
          )}
        </>
      )}

      {/* TIN CỦA TÔI: tin do tài khoản đang đăng nhập đăng */}
      {activeTab === 'mine' && (
        !currentUser ? (
          <div className="empty-state">
            <LogIn size={48} />
            <h3>Vui lòng đăng nhập để xem tin của bạn</h3>
            <button className="btn btn-primary" style={{ marginTop: '1rem' }} onClick={onOpenAuth}>
              Đăng Nhập Ngay
            </button>
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.25rem', flexWrap: 'wrap' }}>
              <button className={`btn btn-sm ${showFinished ? 'btn-secondary' : 'btn-primary'}`} onClick={() => setShowFinished(false)}>
                Đang mở ({myOpenPosts.length})
              </button>
              <button className={`btn btn-sm ${showFinished ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setShowFinished(true)}>
                Đã kết thúc ({myFinishedPosts.length})
              </button>
            </div>
            {shownMyPosts.length === 0 ? (
              <div className="empty-state">
                <AlertCircle size={48} />
                <h3>{showFinished ? 'Bạn chưa có tin nào đã kết thúc' : 'Bạn không có tin nào đang mở'}</h3>
              </div>
            ) : (
              <>
                <div className="cards-grid" ref={gridRef}>
                  {myPages.rows.map((p) => (p.kind === 'lost' ? renderLostCard(p.data, true) : renderItemCard(p.data, true)))}
                </div>
                <Pagination {...myPages.pager} onChange={(p) => { myPages.pager.onChange(p); scrollToGrid(); }} />
              </>
            )}
          </>
        )
      )}

      {/* TAB 3: GỢI Ý TRÙNG KHỚP TỰ ĐỘNG */}
      {activeTab === 'matches' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {matchPages.rows.map((m) => (
            <div
              key={m.MatchID}
              style={{
                background: 'var(--bg-card)',
                border: '1px solid rgba(245, 158, 11, 0.3)',
                borderRadius: '12px',
                padding: '1.25rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '1rem'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <div
                  style={{
                    width: 50,
                    height: 50,
                    borderRadius: '50%',
                    background: 'rgba(245, 158, 11, 0.2)',
                    color: '#fbbf24',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 800
                  }}
                >
                  {m.MatchScore}%
                </div>
                <div>
                  <h4 style={{ fontSize: '1.05rem', fontWeight: 700, color: '#fff' }}>
                    📢 "{m.LostTitle}" <span style={{ color: '#94a3b8' }}>có thể là</span> 📦 "{m.ItemName}"
                  </h4>
                  <p style={{ fontSize: '0.875rem', color: '#94a3b8', marginTop: '0.2rem' }}>{m.Reason}</p>
                </div>
              </div>
              <span className="badge-count badge-amber">Độ tương thích cao</span>
            </div>
          ))}
          <Pagination {...matchPages.pager} />
        </div>
      )}

      {/* TAB 4: YÊU CẦU CỦA TÔI */}
      {activeTab === 'my-claims' && (
        <div className="data-table-container">
          {!currentUser ? (
            <div className="empty-state">
              <LogIn size={48} />
              <h3>Vui lòng đăng nhập để xem lịch sử yêu cầu của bạn</h3>
              <button className="btn btn-primary" style={{ marginTop: '1rem' }} onClick={onOpenAuth}>
                Đăng Nhập Ngay
              </button>
            </div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Mã Yêu Cầu</th>
                  <th>Tên Đồ Vật</th>
                  <th>Lý Do / Bằng Chứng Khớp</th>
                  <th>Ngày Gửi</th>
                  <th>Trạng Thái Xử Lý</th>
                </tr>
              </thead>
              <tbody>
                {claims.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', padding: '2rem' }}>
                      Chưa có yêu cầu nhận đồ nào được tạo.
                    </td>
                  </tr>
                ) : (
                  claimPages.rows.map((c) => (
                    <tr key={c.ClaimID}>
                      <td><strong>#CLM-{c.ClaimID}</strong></td>
                      <td style={{ fontWeight: 700, color: '#a5b4fc' }}>{c.ItemName}</td>
                      <td style={{ maxWidth: 320 }}>{c.OwnershipEvidence}</td>
                      <td>{new Date(c.SubmittedAt).toLocaleString('vi-VN')}</td>
                      <td>
                        <span className={`table-badge badge-status-${c.Status.toLowerCase()}`}>
                          {c.Status === 'PENDING' ? 'Đang chờ CTSV xác minh' : c.AwaitingHandover ? 'Đã duyệt, chờ bạn nhận đồ' : c.Status === 'APPROVED' ? 'Đã nhận đồ' : c.Status === 'VERIFYING' ? 'Đang xác minh' : c.Status === 'REJECTED' ? 'Bị từ chối' : c.Status === 'CANCELLED' ? 'Đã hủy' : c.Status}
                        </span>
                        {['REJECTED', 'CANCELLED'].includes(c.Status) && c.RejectionReason && (
                          <div style={{ fontSize: '0.75rem', color: '#94a3b8', marginTop: 4 }}>{c.RejectionReason}</div>
                        )}
                        {c.AwaitingHandover && c.UserID === currentUser.UserID && (
                          <div style={{ marginTop: 6 }}>
                            <div style={{ fontSize: '0.75rem', color: '#94a3b8', marginBottom: 6 }}>
                              {c.ItemStatus === 'FOUND'
                                ? `Người nhặt: ${c.FinderName || 'Chưa rõ'}${c.FinderPhone ? ` (SĐT ${c.FinderPhone})` : ''}`
                                : `Nơi nhận: ${c.StorageName || 'văn phòng/kho'}`}
                            </div>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              <button className="btn btn-emerald btn-sm" onClick={() => onConfirmReceived(c.ClaimID)}>
                                <CheckCircle size={14} /> Đã nhận được đồ
                              </button>
                              {c.ItemStatus === 'FOUND' && c.FoundByUserID && (
                                <button className="btn btn-secondary btn-sm" onClick={() => onOpenChat(c.FoundByUserID!, c.FinderName || 'Người nhặt đồ')}>
                                  <MessageSquare size={14} /> Nhắn tin
                                </button>
                              )}
                              <button className="btn btn-secondary btn-sm" style={{ color: '#f87171' }} onClick={() => onCancelClaim(c.ClaimID)}>
                                Không phải đồ của tôi
                              </button>
                            </div>
                          </div>
                        )}
                        {['PENDING', 'VERIFYING'].includes(c.Status) && (
                          <button className="btn btn-secondary btn-sm" style={{ marginLeft: 8, color: '#f87171' }} onClick={() => onCancelClaim(c.ClaimID)}>
                            Hủy yêu cầu
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
          {currentUser && <Pagination {...claimPages.pager} />}
        </div>
      )}

      {/* CÁC MODAL */}
      {showLostModal && (
        <ReportLostModal
          categories={categories}
          locations={locations}
          onClose={() => setShowLostModal(false)}
          onSubmit={(data) => {
            submitForm(() => onAddLostReport(data), () => {
              setShowLostModal(false);
              setShowFinished(false);
              setActiveTab('mine');
            });
          }}
        />
      )}

      {showFoundModal && (
        <ReportFoundModal
          categories={categories}
          locations={locations}
          storageLocations={storageLocations}
          onClose={() => setShowFoundModal(false)}
          onSubmit={(data) => {
            submitForm(() => onAddFoundReport(data), () => {
              setShowFoundModal(false);
              setShowFinished(false);
              setActiveTab('mine');
            });
          }}
        />
      )}

      {claimItem && (
        <ClaimModal
          item={claimItem}
          onClose={() => setClaimItem(null)}
          onSubmit={(data) => {
            submitForm(() => onSubmitClaim(data), () => {
              setClaimItem(null);
              setActiveTab('my-claims');
            });
          }}
        />
      )}

      {/* Trình xem chi tiết */}
      {selectedDetail && (
        <div className="modal-overlay">
          <div className="modal-card">
            <div className="modal-header">
              <h2>
                {selectedDetail.type === 'lost' ? '📢 Chi Tiết Bài Báo Mất' : '📦 Chi Tiết Đồ Vật Trong Kho'}
              </h2>
              <button className="modal-close-btn" onClick={() => setSelectedDetail(null)}>
                &times;
              </button>
            </div>
            <div className="modal-body">
              <img
                src={getImageUrl(selectedDetail.data.ImageURL)}
                alt=""
                style={{ width: '100%', height: 240, objectFit: 'cover', borderRadius: 8, marginBottom: '1rem' }}
              />
              <h3 style={{ fontSize: '1.3rem', fontWeight: 800, marginBottom: '0.5rem' }}>
                {selectedDetail.data.Title || selectedDetail.data.ItemName}
              </h3>
              <p style={{ color: '#94a3b8', marginBottom: '1rem' }}>
                {selectedDetail.data.Description || 'Không có mô tả thêm.'}
              </p>
              <div style={{ background: 'rgba(15, 23, 42, 0.6)', padding: '1rem', borderRadius: 8 }}>
                <div><strong>Danh mục:</strong> {selectedDetail.data.CategoryName}</div>
                <div><strong>Địa điểm:</strong> {selectedDetail.data.LocationName}</div>
                {selectedDetail.data.TrackingCode && (
                  <div><strong>Mã Tracking:</strong> <span style={{ color: '#38bdf8', fontWeight: 700 }}>{selectedDetail.data.TrackingCode}</span></div>
                )}
                {selectedDetail.data.DistinguishingFeatures && (
                  <div><strong>Đặc điểm nhận dạng:</strong> {selectedDetail.data.DistinguishingFeatures}</div>
                )}
                {selectedDetail.data.HasHiddenFeatures && (
                  <div style={{ color: '#94a3b8', fontSize: '0.85rem' }}>🔒 Đặc điểm nhận dạng được giữ kín để đối chiếu. Nếu là chủ, hãy mô tả đặc điểm khi gửi yêu cầu nhận đồ.</div>
                )}
                {selectedDetail.data.IdentifyingFeatures && (
                  <div><strong>Đặc điểm nhận dạng:</strong> {selectedDetail.data.IdentifyingFeatures}</div>
                )}
                {selectedDetail.type === 'item' && (
                  <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid rgba(255,255,255,0.1)' }}>
                    {selectedDetail.data.Status === 'FOUND' ? (
                      <div>
                        <div style={{ marginBottom: '0.5rem', color: '#fbbf24', fontWeight: 700 }}>
                          👤 Hiện trạng: Người tìm thấy đang tự giữ món đồ
                        </div>
                        {selectedDetail.data.FinderName && (
                          <div style={{ marginBottom: '0.5rem' }}>
                            <strong>Người nhặt được:</strong> {selectedDetail.data.FinderName}
                          </div>
                        )}
                        {currentUser ? (
                          <div style={{ padding: '0.75rem', background: 'rgba(245, 158, 11, 0.1)', border: '1px solid rgba(245, 158, 11, 0.2)', borderRadius: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div>
                              <strong>📞 SĐT liên hệ:</strong> 
                              <span style={{ color: '#fbbf24', marginLeft: '0.5rem', fontWeight: 700 }}>
                                {selectedDetail.data.FinderPhone || 'Đang cập nhật'}
                              </span>
                            </div>
                            {selectedDetail.data.FoundByUserID && currentUser.UserID !== selectedDetail.data.FoundByUserID && (
                              <button 
                                className="btn btn-emerald btn-sm"
                                onClick={() => {
                                  onOpenChat(selectedDetail.data.FoundByUserID, selectedDetail.data.FinderName || 'Người nhặt đồ');
                                  setSelectedDetail(null);
                                }}
                              >
                                <MessageSquare size={14} style={{ marginRight: 4 }} /> Nhắn tin cho người nhặt
                              </button>
                            )}
                          </div>
                        ) : (
                          <div style={{ padding: '0.75rem', background: 'rgba(255, 255, 255, 0.05)', border: '1px dashed rgba(255, 255, 255, 0.2)', borderRadius: 8, color: '#94a3b8', fontSize: '0.9rem', textAlign: 'center' }}>
                            Vui lòng <span style={{ color: '#38bdf8', cursor: 'pointer', fontWeight: 600 }} onClick={onOpenAuth}>Đăng nhập</span> để liên hệ người nhặt đồ.
                          </div>
                        )}
                      </div>
                    ) : DONE_ITEM_STATUSES.includes(selectedDetail.data.Status) ? (
                      <div style={{ color: '#34d399', fontWeight: 700 }}>
                        ✅ Hiện trạng: {['RETURNED', 'CLAIMED'].includes(selectedDetail.data.Status) ? 'Đã trao trả cho chủ' : 'Đã đóng'}
                      </div>
                    ) : (
                      <div>
                        <div style={{ color: '#34d399', fontWeight: 700, marginBottom: '0.4rem' }}>
                          🏢 Hiện trạng: Đang lưu kho quản lý
                        </div>
                        <div><strong>Kho cất giữ:</strong> {selectedDetail.data.StorageName || 'Kho bảo vệ Tòa A'}</div>
                      </div>
                    )}
                  </div>
                )}
                {selectedDetail.type === 'lost' && selectedDetail.data.UserName && (
                  <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid rgba(255,255,255,0.1)' }}>
                    <div style={{ marginBottom: '0.5rem' }}><strong>Người đăng (Chủ nhân đồ vật):</strong> {selectedDetail.data.UserName}</div>
                    {currentUser ? (
                      <div style={{ padding: '0.75rem', background: 'rgba(56, 189, 248, 0.1)', border: '1px solid rgba(56, 189, 248, 0.2)', borderRadius: 8 }}>
                        <strong>📞 Số điện thoại liên hệ:</strong> 
                        <a href={`tel:${selectedDetail.data.UserPhone}`} style={{ color: '#38bdf8', marginLeft: '0.5rem', fontWeight: 700, textDecoration: 'none', marginRight: '1rem' }}>
                          {selectedDetail.data.UserPhone || 'Không có'}
                        </a>
                        {currentUser.UserID !== selectedDetail.data.UserID && (
                          <button 
                            className="btn btn-emerald btn-sm" 
                            style={{ padding: '4px 8px', fontSize: '0.75rem', float: 'right' }}
                            onClick={() => {
                              onOpenChat(selectedDetail.data.UserID, selectedDetail.data.UserName);
                              setSelectedDetail(null);
                            }}
                          >
                            <MessageSquare size={12} style={{marginRight: 4}}/> Nhắn tin
                          </button>
                        )}
                      </div>
                    ) : (
                      <div style={{ padding: '0.75rem', background: 'rgba(255, 255, 255, 0.05)', border: '1px dashed rgba(255, 255, 255, 0.2)', borderRadius: 8, color: '#94a3b8', fontSize: '0.9rem', textAlign: 'center' }}>
                        Vui lòng <span style={{ color: '#38bdf8', cursor: 'pointer', fontWeight: 600 }} onClick={onOpenAuth}>Đăng nhập</span> để xem thông tin liên hệ và trao đổi với người đăng.
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setSelectedDetail(null)}>
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
