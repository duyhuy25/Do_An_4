import React, { useState } from 'react';
import { Pagination, usePagination } from './Pagination';
import { getPostTypeMeta } from '../classifiedMeta';
import {
  FileText,
  Package,
  CheckCircle,
  Clock,
  ShieldCheck,
  Shield,
  PlusCircle,
  Layers,
  MapPin,
  Activity,
  UserCheck,
  XCircle,
  FolderPlus,
  MapPinPlus,
  ShoppingBag,
  AlertTriangle,
  Tag,
  DollarSign,
  Eye,
  Handshake,
  MessageSquare
} from 'lucide-react';
import {
  LostReport,
  Item,
  Claim,
  Category,
  Location,
  StorageLocation,
  AdminStats,
  AuditLog,
  UserReport,
  ClassifiedPost,
  ClassifiedCategory,
  FoundReport
} from '../types';

const ROWS_PER_PAGE = 5;

interface AdminDashboardProps {
  stats: AdminStats;
  lostReports: LostReport[];
  foundReports?: FoundReport[];
  items: Item[];
  claims: Claim[];
  categories: Category[];
  locations: Location[];
  storageLocations: StorageLocation[];
  auditLogs: AuditLog[];
  userReports?: UserReport[];
  classifiedPosts?: ClassifiedPost[];
  classifiedCategories?: ClassifiedCategory[];
  onApproveLostReport: (id: number, status: 'APPROVED' | 'REJECTED') => void;
  onApproveFoundReport?: (id: number, status: 'APPROVED' | 'REJECTED') => void;
  onStoreItem?: (itemId: number, storageLocationId: number) => void;
  onMoveItem: (id: number, storageLocationId: number) => void;
  onConfirmReceived: (id: number) => void;
  onReviewClaim: (id: number, status: 'APPROVED' | 'REJECTED', rejectionReason?: string, returnNotes?: string) => void;
  onAddCategory: (data: any) => void;
  onAddLocation: (data: any) => void;
  onApproveClassifiedPost?: (id: number, status: string) => void;
  onAddClassifiedCategory?: (data: any) => void;
  onDeleteCategory?: (id: number) => void;
  onDeleteLocation?: (id: number) => void;
  onDeleteClassifiedCategory?: (id: number) => void;
  onResolveReport?: (id: number, status: string, resolution: string) => void;
}

const LOST_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt', REJECTED: 'Đã từ chối', FOUND: 'Đã tìm thấy', CLOSED: 'Đã ẩn'
};

// Nhật ký lưu mã trạng thái của hệ thống; đổi sang tiếng Việt khi hiển thị.
const STATUS_WORDS: Record<string, string> = {
  PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt', REJECTED: 'Từ chối', PROCESSING: 'Đang xử lý', RESOLVED: 'Đã xử lý',
  VERIFYING: 'Đang xác minh', RECEIVED: 'Đã tiếp nhận', STORED: 'Lưu kho', FOUND: 'Đã tìm thấy', RETURNED: 'Đã trao trả',
  IN_PROGRESS: 'Đang thực hiện', SOLD: 'Đã hoàn thành', EXPIRED: 'Hết hạn', CANCELLED: 'Đã hủy', CLOSED: 'Đã đóng'
};
const translateStatusCodes = (text?: string | null) =>
  (text || '').replace(/\b[A-Z][A-Z_]+\b/g, (word) => STATUS_WORDS[word] || word);

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  stats,
  lostReports,
  foundReports = [],
  items,
  claims,
  categories,
  locations,
  storageLocations,
  auditLogs,
  userReports = [],
  classifiedPosts = [],
  classifiedCategories = [],
  onApproveLostReport,
  onApproveFoundReport,
  onStoreItem,
  onMoveItem,
  onReviewClaim,
  onConfirmReceived,
  onAddCategory,
  onAddLocation,
  onApproveClassifiedPost,
  onAddClassifiedCategory,
  onResolveReport,
  onDeleteCategory,
  onDeleteLocation,
  onDeleteClassifiedCategory
}) => {
  const [activeTab, setActiveTab] = useState<'reports' | 'found-reports' | 'classified' | 'items' | 'claims' | 'user-reports' | 'config' | 'logs'>('reports');
  const [itemsFilter, setItemsFilter] = useState<'ALL' | 'STORED' | 'RETURNED'>('ALL');
  const [handoverClaim, setHandoverClaim] = useState<Claim | null>(null);
  const [handoverNotes, setHandoverNotes] = useState<string>('Đã kiểm tra đối chiếu trực tiếp giấy tờ / mở khóa màn hình trùng khớp và bàn giao tài sản.');

  // Classified filter
  const [classifiedFilterStatus, setClassifiedFilterStatus] = useState<string>('ALL');

  // Form states
  const [newCatName, setNewCatName] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [newLocName, setNewLocName] = useState('');
  const [newLocBuilding, setNewLocBuilding] = useState('');
  const [newClassifiedCatName, setNewClassifiedCatName] = useState('');
  const [newClassifiedCatDesc, setNewClassifiedCatDesc] = useState('');

  const pendingLostCount = lostReports.filter((r) => r.Status === 'PENDING').length;
  const pendingFoundCount = foundReports.filter((f) => f.FoundReportStatus === 'PENDING').length;
  const pendingClassifiedCount = classifiedPosts.filter((p) => p.Status === 'PENDING').length;
  const pendingClaimsCount = claims.filter((c) => ['PENDING', 'VERIFYING'].includes(c.Status)).length;
  const pendingReportsCount = userReports.filter((r) => ['PENDING', 'PROCESSING'].includes(r.Status)).length;

  const filteredClassified = classifiedPosts.filter((p) => {
    if (classifiedFilterStatus === 'ALL') return true;
    return p.Status === classifiedFilterStatus;
  });

  const filteredItems = items.filter((i) => {
    if (itemsFilter === 'STORED') return i.Status === 'STORED';
    if (itemsFilter === 'RETURNED') return i.Status === 'RETURNED';
    return ['RECEIVED', 'STORED', 'VERIFYING', 'RETURNED'].includes(i.Status);
  });

  // Phân trang cho từng bảng
  const lostPages = usePagination(lostReports, ROWS_PER_PAGE);
  const foundPages = usePagination(foundReports, ROWS_PER_PAGE);
  const classifiedPages = usePagination(filteredClassified, ROWS_PER_PAGE, classifiedFilterStatus);
  const itemPages = usePagination(filteredItems, ROWS_PER_PAGE, itemsFilter);
  const claimPages = usePagination(claims, ROWS_PER_PAGE);
  const reportPages = usePagination(userReports, ROWS_PER_PAGE);
  const categoryPages = usePagination(categories, ROWS_PER_PAGE);
  const classifiedCategoryPages = usePagination(classifiedCategories, ROWS_PER_PAGE);
  const locationPages = usePagination(locations, ROWS_PER_PAGE);
  const logPages = usePagination(auditLogs, ROWS_PER_PAGE);


  return (
    
    
    <div className="admin-layout" style={{ display: 'flex', minHeight: '100vh', width: '100vw', background: '#0b1120', color: '#f8fafc' }}>

      {/* SIDEBAR */}
      <aside className="admin-sidebar" style={{ width: '260px', background: '#111827', borderRight: '1px solid rgba(255,255,255,0.05)', padding: '1.5rem 1rem', display: 'flex', flexDirection: 'column' }}>
        <div style={{ marginBottom: '2rem', padding: '0 0.5rem' }}>
          <h2 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#fff', letterSpacing: '0.5px' }}>CAMPUS / ADMIN</h2>
          <p style={{ color: '#818cf8', fontSize: '0.75rem', fontWeight: 700, marginTop: '4px', textTransform: 'uppercase' }}>Quản trị hệ thống</p>
        </div>
        
        <style>
          {`
            .admin-nav-item {
              display: flex;
              align-items: center;
              gap: 0.75rem;
              padding: 0.85rem 1rem;
              border-radius: 12px;
              background: transparent;
              border: none;
              color: #94a3b8;
              font-weight: 600;
              font-size: 0.95rem;
              cursor: pointer;
              transition: all 0.2s;
              text-align: left;
            }
            .admin-nav-item:hover {
              background: rgba(255, 255, 255, 0.03);
              color: #f8fafc;
            }
            .admin-nav-item.active {
              background: #6366f1;
              color: #fff;
              box-shadow: 0 4px 12px rgba(99, 102, 241, 0.25);
            }
            .admin-nav-badge {
              margin-left: auto;
              background: rgba(255,255,255,0.2);
              padding: 2px 8px;
              border-radius: 10px;
              font-size: 0.75rem;
            }
          `}
        </style>

        <nav style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
          <button className={`admin-nav-item ${activeTab === 'reports' ? 'active' : ''}`} onClick={() => setActiveTab('reports')}>
            <FileText size={18} /> Duyệt Tin Báo Mất {stats.pendingLost > 0 && <span className="admin-nav-badge">{stats.pendingLost}</span>}
          </button>
          <button className={`admin-nav-item ${activeTab === 'found-reports' ? 'active' : ''}`} onClick={() => setActiveTab('found-reports')}>
            <Handshake size={18} /> Duyệt Tin Báo Nhặt {(stats.pendingFound || pendingFoundCount) > 0 && <span className="admin-nav-badge">{stats.pendingFound || pendingFoundCount}</span>}
          </button>
          <button className={`admin-nav-item ${activeTab === 'classified' ? 'active' : ''}`} onClick={() => setActiveTab('classified')}>
            <ShoppingBag size={18} /> Duyệt Tin Rao Vặt {(stats.pendingClassified ?? 0) > 0 && <span className="admin-nav-badge">{stats.pendingClassified}</span>}
          </button>
          <button className={`admin-nav-item ${activeTab === 'items' ? 'active' : ''}`} onClick={() => setActiveTab('items')}>
            <Package size={18} /> Quản Lý Kho Đồ
          </button>
          <button className={`admin-nav-item ${activeTab === 'claims' ? 'active' : ''}`} onClick={() => setActiveTab('claims')}>
            <UserCheck size={18} /> Yêu Cầu Nhận Lại Đồ {stats.pendingClaims > 0 && <span className="admin-nav-badge">{stats.pendingClaims}</span>}
          </button>
          <button className={`admin-nav-item ${activeTab === 'user-reports' ? 'active' : ''}`} onClick={() => setActiveTab('user-reports')}>
            <AlertTriangle size={18} /> Báo Cáo Vi Phạm {pendingReportsCount > 0 && <span className="admin-nav-badge">{pendingReportsCount}</span>}
          </button>
          <button className={`admin-nav-item ${activeTab === 'config' ? 'active' : ''}`} onClick={() => setActiveTab('config')}>
            <Layers size={18} /> Danh Mục & Địa Điểm
          </button>
          <button className={`admin-nav-item ${activeTab === 'logs' ? 'active' : ''}`} onClick={() => setActiveTab('logs')}>
            <Shield size={18} /> Lịch Sử Hoạt Động
          </button>
        </nav>
        
        <div style={{ marginTop: 'auto', paddingTop: '1rem', borderTop: '1px solid rgba(255,255,255,0.05)' }}>
           <a href="/users" style={{ display: 'block', padding: '0.75rem', color: '#94a3b8', textDecoration: 'none', fontSize: '0.85rem', fontWeight: 600 }}>← Về trang sinh viên</a>
        </div>
      </aside>


      {/* MAIN CONTENT */}
      <main className="admin-main" style={{ flex: 1, padding: '2rem 3rem', height: '100vh', overflowY: 'auto' }}>

      {/* Các widget thống kê */}
      <div className="stats-grid" style={{ marginBottom: '2rem' }}>
        <div className="stat-card">
          <div className="stat-icon blue">
            <FileText size={24} />
          </div>
          <div className="stat-info">
            <h3>{stats.totalLost}</h3>
            <p>Tổng tin báo mất ({stats.pendingLost} chờ duyệt)</p>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon purple" style={{ color: '#a855f7' }}>
            <Handshake size={24} />
          </div>
          <div className="stat-info">
            <h3>{stats.totalFound ?? foundReports.length}</h3>
            <p>Tin báo nhặt ({stats.pendingFound ?? pendingFoundCount} chờ duyệt)</p>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon amber">
            <ShoppingBag size={24} />
          </div>
          <div className="stat-info">
            <h3>{stats.totalClassified || classifiedPosts.length}</h3>
            <p>Tin rao vặt ({stats.pendingClassified ?? classifiedPosts.filter(p => p.Status === 'PENDING').length} chờ duyệt)</p>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon cyan">
            <Package size={24} />
          </div>
          <div className="stat-info">
            <h3>{stats.storedItems}</h3>
            <p>Đồ đang giữ trong kho</p>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon emerald">
            <CheckCircle size={24} />
          </div>
          <div className="stat-info">
            <h3>{stats.returnedItems}</h3>
            <p>Đồ đã trao trả</p>
          </div>
        </div>
      </div>

{/* TAB 1: DUYỆT TIN BÁO MẤT */}
      {activeTab === 'reports' && (
        <div className="data-table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>Mã Bài</th>
                <th>Tiêu Đề Báo Mất</th>
                <th>Người Đăng</th>
                <th>Danh Mục</th>
                <th>Vị Trí Mất</th>
                <th>Ngày Mất</th>
                <th>Trạng Thái</th>
                <th>Hành Động Admin</th>
              </tr>
            </thead>
            <tbody>
              {lostPages.rows.map((r) => (
                <tr key={r.LostReportID}>
                  <td><strong>#LR-{r.LostReportID}</strong></td>
                  <td>
                    <div style={{ fontWeight: 700, maxWidth: '280px', whiteSpace: 'normal', wordWrap: 'break-word' }}>{r.Title}</div>
                    <div style={{ fontSize: '0.775rem', color: '#94a3b8' }}>{r.DistinguishingFeatures}</div>
                  </td>
                  <td>{r.UserName} ({r.UserPhone})</td>
                  <td><span className="card-category">{r.CategoryName}</span></td>
                  <td>{r.LocationName}</td>
                  <td>{new Date(r.LostDate).toLocaleDateString('vi-VN')}</td>
                  <td>
                    <span className={`table-badge badge-status-${r.Status.toLowerCase()}`}>
                      {LOST_STATUS_LABELS[r.Status] || r.Status}
                    </span>
                  </td>
                  <td>
                    {r.Status === 'PENDING' ? (
                      <div style={{ display: 'flex', gap: '0.4rem' }}>
                        <button
                          className="btn btn-emerald btn-sm"
                          onClick={() => onApproveLostReport(r.LostReportID, 'APPROVED')}
                        >
                          <CheckCircle size={14} /> Duyệt
                        </button>
                        <button
                          className="btn btn-rose btn-sm"
                          onClick={() => onApproveLostReport(r.LostReportID, 'REJECTED')}
                        >
                          <XCircle size={14} /> Từ chối
                        </button>
                      </div>
                    ) : (
                      <span style={{ fontSize: '0.8rem', color: '#64748b' }}>Đã xử lý</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination {...lostPages.pager} />
        </div>
      )}

      {/* TAB MỚI: DUYỆT TIN BÁO NHẶT ĐỒ (FOUND REPORTS) */}
      {activeTab === 'found-reports' && (
        <div>
          <div style={{ marginBottom: '1rem' }}>
            <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#f8fafc' }}>
              🤝 KIỂM DUYỆT TIN BÁO NHẶT ĐỒ THẤT LẠC
            </h3>
            <p style={{ color: '#94a3b8', fontSize: '0.875rem', marginTop: '0.2rem' }}>
              Kiểm duyệt nội dung/ảnh chụp trước khi công khai. Phân loại người nhặt đang tự giữ đồ hoặc tiếp nhận nộp vào kho bảo vệ.
            </p>
          </div>

          <div className="data-table-container">
            <table className="data-table sticky-actions">
              <thead>
                <tr>
                  <th>Mã Báo Nhặt</th>
                  <th>Tên Vật Phẩm</th>
                  <th>Người Báo Nhặt</th>
                  <th>Hiện Trạng Lưu Giữ</th>
                  <th>Nơi Nhặt</th>
                  <th>Ngày Nhặt</th>
                  <th>Trạng Thái</th>
                  <th>Hành Động Admin</th>
                </tr>
              </thead>
              <tbody>
                {foundReports.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', color: '#64748b', padding: '2rem' }}>
                      Chưa có tin báo nhặt đồ nào từ người dùng.
                    </td>
                  </tr>
                ) : (
                  foundPages.rows.map((fr) => (
                    <tr key={fr.FoundReportID}>
                      <td>
                        <strong>#FR-{fr.FoundReportID}</strong>
                        <div style={{ fontSize: '0.75rem', color: '#38bdf8' }}>{fr.TrackingCode}</div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 700, color: '#f8fafc' }}>{fr.ItemName}</div>
                        <span className="card-category" style={{ fontSize: '0.75rem' }}>{fr.CategoryName}</span>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{fr.FinderName || 'Chưa cập nhật'}</div>
                        <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                          SĐT: {fr.FinderPhone || '-'}
                        </div>
                      </td>
                      <td>
                        {fr.ItemStatus === 'FOUND' ? (
                          <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#fbbf24', background: 'rgba(245, 158, 11, 0.15)', padding: '2px 8px', borderRadius: '6px' }}>
                            👤 Người nhặt tự giữ
                          </span>
                        ) : (
                          <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#34d399', background: 'rgba(16, 185, 129, 0.15)', padding: '2px 8px', borderRadius: '6px' }}>
                            🏢 Lưu kho: {fr.StorageName || 'Kho bảo vệ'}
                          </span>
                        )}
                      </td>
                      <td>{fr.LocationName || 'Khuôn viên'}</td>
                      <td>{new Date(fr.FoundDate).toLocaleDateString('vi-VN')}</td>
                      <td>
                        <span className={`table-badge badge-status-${fr.FoundReportStatus ? fr.FoundReportStatus.toLowerCase() : 'pending'}`}>
                          {fr.FoundReportStatus === 'APPROVED' ? 'Đã duyệt' : fr.FoundReportStatus === 'REJECTED' ? 'Đã từ chối' : fr.FoundReportStatus === 'RECEIVED' ? 'Đã nộp kho' : fr.FoundReportStatus === 'CLOSED' ? 'Đã kết thúc' : 'Chờ duyệt'}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                          {fr.FoundReportStatus === 'PENDING' && (
                            <div style={{ display: 'flex', gap: '0.35rem' }}>
                              <button
                                className="btn btn-emerald btn-sm"
                                onClick={() => onApproveFoundReport && onApproveFoundReport(fr.FoundReportID, 'APPROVED')}
                                title="Phê duyệt tin báo nhặt"
                              >
                                <CheckCircle size={14} /> Duyệt Tin
                              </button>
                              <button
                                className="btn btn-rose btn-sm"
                                onClick={() => onApproveFoundReport && onApproveFoundReport(fr.FoundReportID, 'REJECTED')}
                                title="Từ chối tin này"
                              >
                                <XCircle size={14} /> Từ Chối
                              </button>
                            </div>
                          )}
                          {['FOUND', 'RECEIVED'].includes(fr.ItemStatus) && ['PENDING', 'APPROVED'].includes(fr.FoundReportStatus) && (
                            <div style={{ display: 'flex', gap: '0.3rem', alignItems: 'center' }}>
                              <select
                                style={{ background: '#1e293b', color: '#f8fafc', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', fontSize: '0.75rem', padding: '3px 6px' }}
                                onChange={(e) => {
                                  if (e.target.value && onStoreItem) {
                                    onStoreItem(fr.ItemID, Number(e.target.value));
                                  }
                                }}
                                defaultValue=""
                              >
                                <option value="" disabled>Tiếp nhận vào kho...</option>
                                {storageLocations.map((s) => (
                                  <option key={s.StorageLocationID} value={s.StorageLocationID}>
                                    📥 Nộp vào {s.StorageName}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                          {fr.FoundReportStatus === 'APPROVED' && fr.ItemStatus !== 'FOUND' && (
                            <span style={{ fontSize: '0.75rem', color: '#64748b' }}>Đã hoàn tất lưu kho</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <Pagination {...foundPages.pager} />
          </div>
        </div>
      )}

      {/* TAB 2: DUYỆT & QUẢN LÝ TIN RAO VẶT (CLASSIFIEDS) */}
      {activeTab === 'classified' && (
        <div>
          {/* Status Filter for Classifieds */}
          <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
            {['ALL', 'PENDING', 'APPROVED', 'IN_PROGRESS', 'SOLD', 'EXPIRED', 'REJECTED'].map((st) => (
              <button
                key={st}
                className={`portal-btn ${classifiedFilterStatus === st ? 'active' : ''}`}
                onClick={() => setClassifiedFilterStatus(st)}
              >
                {st === 'ALL' ? 'Tất cả' :
                 st === 'PENDING' ? 'Chờ duyệt' :
                 st === 'APPROVED' ? 'Đã duyệt' :
                 st === 'IN_PROGRESS' ? 'Đang giao dịch' :
                 st === 'SOLD' ? 'Đã hoàn thành' :
                 st === 'EXPIRED' ? 'Hết hạn' : 'Đã từ chối'}
                {st === 'PENDING' && pendingClassifiedCount > 0 && (
                  <span className="badge-count badge-amber" style={{ marginLeft: 3 }}>
                    {pendingClassifiedCount}
                  </span>
                )}
              </button>
            ))}
          </div>

          <div className="data-table-container">
            <table className="data-table sticky-actions">
              <thead>
                <tr>
                  <th>Mã Tin</th>
                  <th>Tiêu Đề & Loại Tin</th>
                  <th>Người Đăng & Liên Hệ</th>
                  <th>Danh Mục / Khu Vực</th>
                  <th>Mức Giá</th>
                  <th>Hạn Đăng / Hạn Việc</th>
                  <th>Trạng Thái</th>
                  <th>Hành Động Admin</th>
                </tr>
              </thead>
              <tbody>
                {filteredClassified.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', color: '#64748b', padding: '2rem' }}>
                      Không có bài đăng rao vặt nào theo điều kiện lọc.
                    </td>
                  </tr>
                ) : (
                  classifiedPages.rows.map((post) => {
                    const typeMeta = getPostTypeMeta(post.PostType);
                    return (
                      <tr key={post.PostID}>
                        <td><strong>#CP-{post.PostID}</strong></td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '2px' }}>
                            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: typeMeta.color }}>
                              {typeMeta.icon} {typeMeta.label}
                            </span>
                          </div>
                          <div style={{ fontWeight: 700, color: '#f8fafc', maxWidth: '280px', whiteSpace: 'normal', wordWrap: 'break-word' }}>{post.Title}</div>
                          <div style={{ fontSize: '0.75rem', color: '#94a3b8', maxWidth: '300px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {post.Description}
                          </div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{post.UserName}</div>
                          <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                            SĐT: {post.ContactPhone || post.UserPhone || '-'}
                          </div>
                          {post.ContactZalo && (
                            <div style={{ fontSize: '0.75rem', color: '#38bdf8' }}>
                              Zalo: {post.ContactZalo}
                            </div>
                          )}
                        </td>
                        <td>
                          <div><span className="card-category">{post.CategoryName}</span></div>
                          <div style={{ fontSize: '0.75rem', color: '#94a3b8', marginTop: '2px' }}>
                            📍 {post.LocationName || 'Toàn trường'}
                          </div>
                        </td>
                        <td style={{ fontWeight: 700, color: post.Price ? '#10b981' : '#38bdf8' }}>
                          {post.Price ? `${Number(post.Price).toLocaleString('vi-VN')} ₫` : 'Thỏa thuận'}
                        </td>
                        <td style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                          {post.DeliveryDeadline && (
                            <div style={{ color: '#fbbf24' }}>
                              ⏰ Hạn việc: {new Date(post.DeliveryDeadline).toLocaleDateString('vi-VN')}
                            </div>
                          )}
                          {post.PostExpiryDate && (
                            <div>
                              ⏳ Hạn tin: {new Date(post.PostExpiryDate).toLocaleDateString('vi-VN')}
                            </div>
                          )}
                        </td>
                        <td>
                          <span className={`table-badge badge-status-${post.Status.toLowerCase()}`}>
                            {post.Status === 'APPROVED' ? 'Đã duyệt' :
                             post.Status === 'PENDING' ? 'Chờ duyệt' :
                             post.Status === 'IN_PROGRESS' ? 'Đang giao dịch' :
                             post.Status === 'SOLD' ? 'Đã hoàn thành' :
                             post.Status === 'EXPIRED' ? 'Hết hạn' :
                             post.Status === 'CLOSED' ? 'Đã đóng' :
                             post.Status === 'REJECTED' ? 'Đã từ chối' : post.Status}
                          </span>
                        </td>
                        <td>
                          {post.Status === 'PENDING' ? (
                            <div style={{ display: 'flex', gap: '0.4rem' }}>
                              <button
                                className="btn btn-emerald btn-sm"
                                onClick={() => onApproveClassifiedPost && onApproveClassifiedPost(post.PostID, 'APPROVED')}
                                title="Phê duyệt bài viết"
                              >
                                <CheckCircle size={14} /> Duyệt
                              </button>
                              <button
                                className="btn btn-rose btn-sm"
                                onClick={() => onApproveClassifiedPost && onApproveClassifiedPost(post.PostID, 'REJECTED')}
                                title="Từ chối duyệt bài"
                              >
                                <XCircle size={14} /> Từ chối
                              </button>
                            </div>
                          ) : post.Status === 'APPROVED' || post.Status === 'IN_PROGRESS' ? (
                            <button
                              className="btn btn-secondary btn-sm"
                              style={{ color: '#f87171' }}
                              onClick={() => onApproveClassifiedPost && onApproveClassifiedPost(post.PostID, 'CLOSED')}
                              title="Đóng / Gỡ bài viết này"
                            >
                              Đóng bài
                            </button>
                          ) : (
                            <span style={{ fontSize: '0.8rem', color: '#64748b' }}>Đã hoàn tất</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
            <Pagination {...classifiedPages.pager} />
          </div>
        </div>
      )}

      {/* TAB 3: QUẢN LÝ KHO ĐỒ (INVENTORY) */}
      {activeTab === 'items' && (
        <div>
          <div style={{ marginBottom: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#f8fafc' }}>
                📦 QUẢN LÝ KHO ĐỒ & HIỆN VẬT LƯU TRỮ
              </h3>
              <p style={{ color: '#94a3b8', fontSize: '0.875rem', marginTop: '0.2rem' }}>
                Danh sách hiện vật thực tế đang được cất giữ tại các kho bảo vệ. Việc bàn giao trao trả được thực hiện tại mục "Yêu Cầu Nhận Lại Đồ".
              </p>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button
                className={`portal-btn ${itemsFilter === 'ALL' ? 'active' : ''}`}
                onClick={() => setItemsFilter('ALL')}
              >
                Tất cả đồ kho
              </button>
              <button
                className={`portal-btn ${itemsFilter === 'STORED' ? 'active' : ''}`}
                onClick={() => setItemsFilter('STORED')}
              >
                Đang trong kho ({items.filter(i => i.Status === 'STORED').length})
              </button>
              <button
                className={`portal-btn ${itemsFilter === 'RETURNED' ? 'active' : ''}`}
                onClick={() => setItemsFilter('RETURNED')}
              >
                Đã xuất kho trao trả ({items.filter(i => i.Status === 'RETURNED').length})
              </button>
            </div>
          </div>

          <div className="data-table-container">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Mã Tracking</th>
                  <th>Tên Đồ Vật Nhặt Được</th>
                  <th>Nơi Nhặt</th>
                  <th>Kho Lưu Trữ Hiện Tại</th>
                  <th>Ngày Nhặt</th>
                  <th>Tình Trạng Kho</th>
                  <th>Chuyển / Đổi Vị Trí Kho</th>
                </tr>
              </thead>
              <tbody>
                {itemPages.rows.map((i) => (
                    <tr key={i.ItemID}>
                      <td><strong style={{ color: '#38bdf8' }}>{i.TrackingCode}</strong></td>
                      <td style={{ fontWeight: 700 }}>
                        <div>{i.ItemName}</div>
                        <span className="card-category" style={{ fontSize: '0.75rem' }}>{i.CategoryName}</span>
                      </td>
                      <td>{i.LocationName}</td>
                      <td>
                        <strong style={{ color: '#a5b4fc' }}>{i.StorageName || 'Kho bảo vệ Tòa A'}</strong>
                      </td>
                      <td>{new Date(i.FoundDate).toLocaleDateString('vi-VN')}</td>
                      <td>
                        <span className={`table-badge badge-status-${i.Status.toLowerCase()}`}>
                          {i.Status === 'STORED' ? 'Trong kho' : i.Status === 'RETURNED' ? 'Đã xuất kho trao trả' : i.Status === 'RECEIVED' ? 'Kho đã nhận' : i.Status === 'VERIFYING' ? 'Đang xác minh' : i.Status}
                        </span>
                      </td>
                      <td>
                        {['RECEIVED', 'STORED', 'VERIFYING'].includes(i.Status) ? (
                          <select
                            style={{ background: '#1e293b', color: '#f8fafc', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', fontSize: '0.8rem', padding: '4px 8px' }}
                            value={i.StorageLocationID || ''}
                            onChange={(e) => {
                              if (e.target.value) {
                                onMoveItem(i.ItemID, Number(e.target.value));
                              }
                            }}
                          >
                            {storageLocations.map((s) => (
                              <option key={s.StorageLocationID} value={s.StorageLocationID}>
                                Chuyển đến: {s.StorageName}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span style={{ fontSize: '0.8rem', color: '#10b981', fontWeight: 600 }}>Đã bàn giao cho chủ nhân</span>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
            <Pagination {...itemPages.pager} />
          </div>
        </div>
      )}

      {/* TAB 4: XỬ LÝ YÊU CẦU NHẬN LẠI & BÀN GIAO TRAO TRẢ */}
      {activeTab === 'claims' && (
        <div>
          <div style={{ marginBottom: '1rem' }}>
            <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#f8fafc' }}>
              🤝 THẨM ĐỊNH YÊU CẦU NHẬN LẠI & BÀN GIAO TRAO TRẢ
            </h3>
            <p style={{ color: '#94a3b8', fontSize: '0.875rem', marginTop: '0.2rem' }}>
              Kiểm tra bằng chứng xác minh quyền sở hữu do sinh viên gửi lên. Khi sinh viên đến trực tiếp kho, cán bộ đối chiếu và bấm "Xác Nhận Đã Trao Trả" để lập biên bản bàn giao.
            </p>
          </div>

          <div className="data-table-container">
            <table className="data-table sticky-actions">
              <thead>
                <tr>
                  <th>Mã Đơn</th>
                  <th>Vật Phẩm & Vị Trí Kho</th>
                  <th>Sinh Viên Yêu Cầu</th>
                  <th>Lý Do & Bằng Chứng Xác Minh</th>
                  <th>Thời Gian Gửi</th>
                  <th>Trạng Thái</th>
                  <th>Quyết Định Bàn Giao</th>
                </tr>
              </thead>
              <tbody>
                {claims.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', color: '#64748b', padding: '2rem' }}>
                      Chưa có yêu cầu nhận lại đồ nào từ sinh viên.
                    </td>
                  </tr>
                ) : (
                  claimPages.rows.map((c) => (
                    <tr key={c.ClaimID}>
                      <td><strong>#CLM-{c.ClaimID}</strong></td>
                      <td>
                        <div style={{ fontWeight: 700, color: '#a5b4fc' }}>{c.ItemName}</div>
                        {c.TrackingCode && <div style={{ fontSize: '0.75rem', color: '#38bdf8' }}>Mã: {c.TrackingCode}</div>}
                        <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                          {c.ItemStatus === 'FOUND' ? `👤 Người nhặt giữ: ${c.FinderName || 'Chưa rõ'}` : `🏢 ${c.StorageName || 'Kho bảo vệ'}`}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{c.UserName}</div>
                        <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>{c.UserEmail}</div>
                        <div style={{ fontSize: '0.75rem', color: '#38bdf8' }}>📞 {c.UserPhone || '-'}</div>
                      </td>
                      <td style={{ maxWidth: 300, fontSize: '0.85rem' }}>
                        {c.ClaimReason && (
                          <div style={{ color: '#cbd5e1', marginBottom: '0.3rem' }}>
                            <em>"{c.ClaimReason}"</em>
                          </div>
                        )}
                        <div style={{ background: 'rgba(255,255,255,0.03)', padding: '6px 8px', borderRadius: '6px', border: '1px solid rgba(255,255,255,0.06)' }}>
                          <strong>Bằng chứng:</strong> {c.OwnershipEvidence}
                        </div>
                      </td>
                      <td>{new Date(c.SubmittedAt).toLocaleString('vi-VN')}</td>
                      <td>
                        <span className={`table-badge badge-status-${c.Status.toLowerCase()}`}>
                          {c.Status === 'PENDING' ? 'Chờ duyệt' : c.Status === 'VERIFYING' ? 'Đang xác minh' : c.Status === 'CANCELLED' ? 'Đã hủy' : c.AwaitingHandover ? 'Chờ chủ xác nhận' : c.Status === 'APPROVED' ? 'Đã trao trả' : c.Status === 'REJECTED' ? 'Đã từ chối' : c.Status}
                        </span>
                        {c.ReturnDate && (
                          <div style={{ fontSize: '0.75rem', color: '#10b981', marginTop: '0.25rem' }}>
                            ✓ Trả ngày: {new Date(c.ReturnDate).toLocaleDateString('vi-VN')}
                          </div>
                        )}
                      </td>
                      <td>
                        {['PENDING', 'VERIFYING'].includes(c.Status) ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                            <button
                              className="btn btn-emerald btn-sm"
                              onClick={() => setHandoverClaim(c)}
                              title={c.ItemStatus === 'FOUND' ? 'Xác minh đúng chủ, chờ chủ đồ xác nhận đã nhận' : 'Duyệt hồ sơ và hoàn tất trao trả cho sinh viên'}
                            >
                              <CheckCircle size={14} /> {c.ItemStatus === 'FOUND' ? 'Duyệt Chủ Đồ' : 'Duyệt & Bàn Giao'}
                            </button>
                            <button
                              className="btn btn-rose btn-sm"
                              onClick={() => {
                                const reason = prompt('Nhập lý do từ chối yêu cầu nhận đồ này:');
                                if (reason !== null) {
                                  onReviewClaim(c.ClaimID, 'REJECTED', reason);
                                }
                              }}
                            >
                              <XCircle size={14} /> Từ Chối
                            </button>
                          </div>
                        ) : c.AwaitingHandover ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                            <button className="btn btn-emerald btn-sm" onClick={() => onConfirmReceived(c.ClaimID)} title="Dùng khi chủ đồ đã nhận nhưng quên xác nhận">
                              <CheckCircle size={14} /> Xác Nhận Thay
                            </button>
                            <button
                              className="btn btn-rose btn-sm"
                              onClick={() => {
                                const reason = prompt('Nhập lý do hủy duyệt (ví dụ: hai bên không gặp được, sai chủ):');
                                if (reason !== null) onReviewClaim(c.ClaimID, 'REJECTED', reason);
                              }}
                            >
                              <XCircle size={14} /> Hủy Duyệt
                            </button>
                          </div>
                        ) : (
                          <div>
                            {c.Status === 'APPROVED'
                              ? <span style={{ fontSize: '0.8rem', color: '#10b981', fontWeight: 700 }}>✓ Hoàn tất bàn giao</span>
                              : <span style={{ fontSize: '0.8rem', color: '#94a3b8' }}>{c.RejectionReason || 'Đã kết thúc'}</span>}
                            {c.ReturnNotes && (
                              <div style={{ fontSize: '0.7rem', color: '#94a3b8', marginTop: '2px' }}>
                                {c.ReturnNotes}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <Pagination {...claimPages.pager} />
          </div>
        </div>
      )}

      {/* TAB 5: BÁO CÁO VI PHẠM (USER REPORTS) */}
      {activeTab === 'user-reports' && (
        <div className="data-table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>Mã BC</th>
                <th>Người Báo Cáo</th>
                <th>Đối Tượng Bị Báo Cáo</th>
                <th>Lý Do Vi Phạm</th>
                <th>Thời Gian Gửi</th>
                <th>Trạng Thái</th>
                <th>Xử Lý Admin</th>
              </tr>
            </thead>
            <tbody>
              {userReports.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', color: '#64748b', padding: '2rem' }}>
                    Chưa có báo cáo vi phạm nào từ người dùng.
                  </td>
                </tr>
              ) : (
                reportPages.rows.map((report) => (
                  <tr key={report.ReportID}>
                    <td><strong>#RPT-{report.ReportID}</strong></td>
                    <td style={{ fontWeight: 600 }}>{report.ReportedByName}</td>
                    <td style={{ fontWeight: 700, color: '#f43f5e' }}>
                      {report.PostID ? `[Rao vặt #${report.PostID}] ${report.TargetTitle}` : report.TargetTitle}
                    </td>
                    <td style={{ maxWidth: 300, fontSize: '0.85rem' }}>{report.Reason}</td>
                    <td>{new Date(report.CreatedAt).toLocaleString('vi-VN')}</td>
                    <td>
                      <span className={`table-badge badge-status-${report.Status.toLowerCase()}`}>
                        {report.Status === 'PENDING' ? 'Chờ xử lý' : report.Status === 'PROCESSING' ? 'Đang xử lý' :
                         report.Status === 'RESOLVED' ? 'Đã giải quyết' :
                         report.Status === 'REJECTED' ? 'Đã bác bỏ' : report.Status}
                      </span>
                    </td>
                    <td>
                      {['PENDING', 'PROCESSING'].includes(report.Status) ? (
                        <div style={{ display: 'flex', gap: '0.4rem' }}>
                          <button
                            className="btn btn-emerald btn-sm"
                            onClick={() => onResolveReport && onResolveReport(report.ReportID, 'RESOLVED', 'Admin đã tiếp nhận và xử lý vi phạm.')}
                          >
                            <CheckCircle size={14} /> Xử lý xong
                          </button>
                          <button
                            className="btn btn-rose btn-sm"
                            onClick={() => onResolveReport && onResolveReport(report.ReportID, 'REJECTED', 'Bác bỏ báo cáo do không đủ căn cứ.')}
                          >
                            <XCircle size={14} /> Bác bỏ
                          </button>
                        </div>
                      ) : (
                        <span style={{ fontSize: '0.8rem', color: '#64748b' }}>Đã xong</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          <Pagination {...reportPages.pager} />
        </div>
      )}

      {/* TAB 6: QUẢN LÝ DANH MỤC VÀ ĐỊA ĐIỂM */}
      {activeTab === 'config' && (
        <div className="admin-config-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '1.25rem' }}>
          {/* Categories Card (Lost & Found) */}
          <div className="filter-card" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
            <h3 style={{ fontSize: '1rem', fontWeight: 800, marginBottom: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <FolderPlus size={18} className="text-cyan" /> Danh Mục Đồ Thất Lạc ({categories.length})
            </h3>
            <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '0.8rem' }}>
              <input
                type="text"
                className="form-control"
                placeholder="Tên danh mục..."
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
              />
              <button
                className="btn btn-primary btn-sm"
                onClick={() => {
                  if (newCatName) {
                    onAddCategory({ CategoryName: newCatName, Description: newCatDesc });
                    setNewCatName('');
                    setNewCatDesc('');
                  }
                }}
              >
                Thêm
              </button>
            </div>

            <div className="data-table-container" style={{ maxHeight: 260, overflowY: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Tên</th>
                    <th style={{ width: 60 }}>Xóa</th>
                  </tr>
                </thead>
                <tbody>
                  {categoryPages.rows.map((cat) => (
                    <tr key={cat.CategoryID}>
                      <td>#{cat.CategoryID}</td>
                      <td style={{ fontWeight: 700 }}>{cat.CategoryName}</td>
                      <td><button className="btn btn-rose btn-sm" onClick={() => onDeleteCategory && onDeleteCategory(cat.CategoryID)} title="Xóa">X</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pagination {...categoryPages.pager} />
            </div>
          </div>

          {/* Classified Categories Card */}
          <div className="filter-card" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
            <h3 style={{ fontSize: '1rem', fontWeight: 800, marginBottom: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <ShoppingBag size={18} className="text-amber" /> Danh Mục Rao Vặt ({classifiedCategories.length})
            </h3>
            <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '0.8rem' }}>
              <input
                type="text"
                className="form-control"
                placeholder="Tên mục rao vặt..."
                value={newClassifiedCatName}
                onChange={(e) => setNewClassifiedCatName(e.target.value)}
              />
              <button
                className="btn btn-amber btn-sm"
                onClick={() => {
                  if (newClassifiedCatName && onAddClassifiedCategory) {
                    onAddClassifiedCategory({ CategoryName: newClassifiedCatName, Description: newClassifiedCatDesc });
                    setNewClassifiedCatName('');
                    setNewClassifiedCatDesc('');
                  }
                }}
              >
                Thêm
              </button>
            </div>

            <div className="data-table-container" style={{ maxHeight: 260, overflowY: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Tên Mục</th>
                    <th style={{ width: 60 }}>Xóa</th>
                  </tr>
                </thead>
                <tbody>
                  {classifiedCategoryPages.rows.map((cc) => (
                    <tr key={cc.ClassifiedCategoryID}>
                      <td>#{cc.ClassifiedCategoryID}</td>
                      <td style={{ fontWeight: 700 }}>{cc.CategoryName}</td>
                      <td><button className="btn btn-rose btn-sm" onClick={() => onDeleteClassifiedCategory && onDeleteClassifiedCategory(cc.ClassifiedCategoryID)} title="Xóa">X</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pagination {...classifiedCategoryPages.pager} />
            </div>
          </div>

          {/* Locations Card */}
          <div className="filter-card" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
            <h3 style={{ fontSize: '1rem', fontWeight: 800, marginBottom: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <MapPinPlus size={18} className="text-emerald" /> Địa Điểm / KTX ({locations.length})
            </h3>
            <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '0.8rem' }}>
              <input
                type="text"
                className="form-control"
                placeholder="Tên địa điểm..."
                value={newLocName}
                onChange={(e) => setNewLocName(e.target.value)}
              />
              <input
                type="text"
                className="form-control"
                placeholder="Tòa nhà"
                value={newLocBuilding}
                onChange={(e) => setNewLocBuilding(e.target.value)}
              />
              <button
                className="btn btn-emerald btn-sm"
                onClick={() => {
                  if (newLocName) {
                    onAddLocation({ LocationName: newLocName, Building: newLocBuilding, Floor: '' });
                    setNewLocName('');
                    setNewLocBuilding('');
                  }
                }}
              >
                Thêm
              </button>
            </div>

            <div className="data-table-container" style={{ maxHeight: 260, overflowY: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Địa Điểm</th>
                    <th style={{ width: 60 }}>Xóa</th>
                  </tr>
                </thead>
                <tbody>
                  {locationPages.rows.map((loc) => (
                    <tr key={loc.LocationID}>
                      <td>#{loc.LocationID}</td>
                      <td style={{ fontWeight: 700 }}>{loc.LocationName} {loc.Building ? `(${loc.Building})` : ''}</td>
                      <td><button className="btn btn-rose btn-sm" onClick={() => onDeleteLocation && onDeleteLocation(loc.LocationID)} title="Xóa">X</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pagination {...locationPages.pager} />
            </div>
          </div>
        </div>
      )}

      {/* TAB 7: NHẬT KÝ HỆ THỐNG */}
      {activeTab === 'logs' && (
        <div className="data-table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>Mã Log</th>
                <th>Thao Tác System</th>
                <th>Bảng Dữ Liệu</th>
                <th>Chi Tiết Nhật Ký</th>
                <th>Thời Gian Thực Hiện</th>
              </tr>
            </thead>
            <tbody>
              {logPages.rows.map((log) => (
                <tr key={log.LogID}>
                  <td>#LOG-{log.LogID}</td>
                  <td>
                    <span style={{ fontWeight: 700, color: '#38bdf8' }}>{log.Action}</span>
                  </td>
                  <td>{log.EntityName}</td>
                  <td>{translateStatusCodes(log.Details)}</td>
                  <td>{new Date(log.CreatedAt).toLocaleString('vi-VN')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination {...logPages.pager} />
        </div>
      )}

      {/* MODAL BIÊN BẢN BÀN GIAO TRAO TRẢ */}
      {handoverClaim && (
        <div className="modal-overlay">
          <div className="modal-card" style={{ maxWidth: '520px' }}>
            <div className="modal-header">
              <h2>{handoverClaim.ItemStatus === 'FOUND' ? '🤝 Xác Minh Chủ Đồ' : '🤝 Biên Bản Bàn Giao & Trao Trả Tài Sản'}</h2>
              <button className="modal-close-btn" onClick={() => setHandoverClaim(null)}>
                <XCircle size={20} />
              </button>
            </div>
            <div className="modal-body">
              <div style={{ background: 'rgba(16, 185, 129, 0.1)', padding: '1rem', borderRadius: '8px', border: '1px solid rgba(16, 185, 129, 0.25)', marginBottom: '1rem' }}>
                <div>Món đồ trao trả: <strong style={{ color: '#fff' }}>{handoverClaim.ItemName}</strong></div>
                <div>Sinh viên tiếp nhận: <strong style={{ color: '#34d399' }}>{handoverClaim.UserName}</strong> ({handoverClaim.UserEmail})</div>
                <div>Số điện thoại: <strong>{handoverClaim.UserPhone || '-'}</strong></div>
              </div>

              {handoverClaim.ItemStatus === 'FOUND' ? (
                <p style={{ fontSize: '0.9rem', color: '#cbd5e1' }}>
                  Đồ đang do <strong>{handoverClaim.FinderName || 'người nhặt'}</strong> giữ. Sau khi duyệt, hai bên tự hẹn gặp. Hệ thống chỉ ghi "Đã trao trả" khi chủ đồ bấm <strong>Đã nhận được đồ</strong>.
                </p>
              ) : (<>
              <div className="form-group full-width">
                <label style={{ display: 'block', marginBottom: '0.35rem', fontWeight: 600 }}>Ghi chú đối chiếu & Bàn giao thực tế *</label>
                <textarea
                  className="form-control"
                  rows={3}
                  value={handoverNotes}
                  onChange={(e) => setHandoverNotes(e.target.value)}
                  placeholder="Ghi nhận phương thức đối chiếu (mở khóa trước mặt, thẻ SV/CCCD...)"
                />
              </div>
              <p style={{ fontSize: '0.8rem', color: '#94a3b8', marginTop: '0.5rem' }}>
                * Khi bấm xác nhận, hệ thống sẽ tự động cập nhật trạng thái món đồ thành <strong>Đã trao trả</strong> và ghi nhận vào sổ theo dõi bàn giao (Bảng Returns).
              </p>
              </>)}
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setHandoverClaim(null)}>
                Hủy bỏ
              </button>
              <button
                className="btn btn-emerald"
                onClick={() => {
                  onReviewClaim(handoverClaim.ClaimID, 'APPROVED', undefined, handoverNotes);
                  setHandoverClaim(null);
                }}
              >
                <CheckCircle size={16} /> {handoverClaim.ItemStatus === 'FOUND' ? 'Duyệt Chủ Đồ' : 'Xác Nhận Bàn Giao Trao Trả'}
              </button>
            </div>
          </div>
        </div>
      )}
      </main>
    </div>
  );
};
