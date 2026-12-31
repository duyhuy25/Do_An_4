import React, { useState, useEffect } from 'react';
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import './styles.css';
import { Navbar, PortalType } from './components/Navbar';
import { LostFoundDetail, UserPortal } from './components/UserPortal';
import { ClassifiedPortal } from './components/ClassifiedPortal';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthModal } from './components/AuthModal';
import { ChatLauncher, ChatTarget } from './components/ChatLauncher';
import { ShareRef, buildShareCards } from './chatShare';
import { Footer } from './components/Footer';
import { ExtraInfoPanel } from './components/ExtraInfoPanel';
import {
  LostReport,
  Item,
  Category,
  Location,
  StorageLocation,
  MatchSuggestion,
  Claim,
  AdminStats,
  AuditLog,
  UserReport,
  User,
  ClassifiedCategory,
  ClassifiedPost,
  FoundReport,
  AppNotification
} from './types';
import { apiFetch, jsonBody, readErrorMessage, getStoredUser, storeUser, AUTH_EXPIRED_EVENT } from './api';

const EMPTY_STATS: AdminStats = {
  totalLost: 0,
  pendingLost: 0,
  totalItems: 0,
  storedItems: 0,
  returnedItems: 0,
  pendingClaims: 0,
  totalUsers: 0,
  totalClassified: 0,
  pendingClassified: 0,
  activeClassified: 0,
  inProgressClassified: 0
};

const isStaffUser = (user: User | null) =>
  !!user && (user.RoleName === 'Admin' || user.RoleName === 'Staff' || user.RoleID === 3 || user.RoleID === 2);

// Đọc JSON khi thành công, còn không thì trả giá trị mặc định (ví dụ khi không đủ quyền).
async function jsonOr<T>(request: Promise<Response> | null, fallback: T): Promise<T> {
  if (!request) return fallback;
  try {
    const res = await request;
    return res.ok ? ((await res.json()) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function App() {
  const navigate = useNavigate();
  const location = useLocation();

  const currentPortal = location.pathname.includes('/admin')
    ? 'admin'
    : location.pathname.includes('/classified')
      ? 'classified'
      : 'lost';

  const [currentUser, setCurrentUser] = useState<User | null>(() => getStoredUser());
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [postToOpen, setPostToOpen] = useState<number | null>(null);
  const [detailToOpen, setDetailToOpen] = useState<LostFoundDetail | null>(null);
  const [chatTarget, setChatTarget] = useState<ChatTarget | null>(null);

  // Dữ liệu đồ thất lạc
  const [categories, setCategories] = useState<Category[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [storageLocations, setStorageLocations] = useState<StorageLocation[]>([]);
  const [lostReports, setLostReports] = useState<LostReport[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [foundReports, setFoundReports] = useState<FoundReport[]>([]);
  const [matchSuggestions, setMatchSuggestions] = useState<MatchSuggestion[]>([]);

  // Dữ liệu dịch vụ rao vặt (Classifieds)
  const [classifiedCategories, setClassifiedCategories] = useState<ClassifiedCategory[]>([]);
  const [classifiedPosts, setClassifiedPosts] = useState<ClassifiedPost[]>([]);

  // Dữ liệu admin & hệ thống
  const [adminStats, setAdminStats] = useState<AdminStats>(EMPTY_STATS);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [userReports, setUserReports] = useState<UserReport[]>([]);

  const isAdminOrStaff = isStaffUser(currentUser);

  // Tải dữ liệu: dữ liệu quản trị chỉ tải khi là Admin/Staff, dữ liệu cá nhân chỉ tải khi đã đăng nhập.
  const fetchData = async () => {
    const loggedIn = !!currentUser;
    const staff = isStaffUser(currentUser);
    const staffOnly = (path: string) => (staff ? apiFetch(path) : null);

    const [
      cats, locs, storages, lost, itemList, claimList, matches,
      stats, logs, reports, found, classifiedCats, posts
    ] = await Promise.all([
      jsonOr<Category[]>(apiFetch('/categories'), []),
      jsonOr<Location[]>(apiFetch('/locations'), []),
      jsonOr<StorageLocation[]>(apiFetch('/storage-locations'), []),
      jsonOr<LostReport[]>(apiFetch('/lost-reports'), []),
      jsonOr<Item[]>(apiFetch('/items'), []),
      jsonOr<Claim[]>(loggedIn ? apiFetch('/claims') : null, []),
      jsonOr<MatchSuggestion[]>(loggedIn ? apiFetch('/match-suggestions') : null, []),
      jsonOr<AdminStats>(staffOnly('/admin/stats'), EMPTY_STATS),
      jsonOr<AuditLog[]>(staffOnly('/admin/logs'), []),
      jsonOr<UserReport[]>(staffOnly('/admin/reports'), []),
      jsonOr<FoundReport[]>(staffOnly('/found-reports'), []),
      jsonOr<ClassifiedCategory[]>(apiFetch('/classified-categories'), []),
      jsonOr<ClassifiedPost[]>(apiFetch('/classified-posts'), [])
    ]);

    setCategories(cats);
    setLocations(locs);
    setStorageLocations(storages);
    setLostReports(lost);
    setItems(itemList);
    setClaims(claimList);
    setMatchSuggestions(matches);
    setAdminStats(stats);
    setAuditLogs(logs);
    setUserReports(reports);
    setFoundReports(found);
    setClassifiedCategories(classifiedCats);
    setClassifiedPosts(posts);
  };

  useEffect(() => {
    setChatTarget(null);
    fetchData();
  }, [currentUser]);

  // Đồng bộ người dùng hiện tại vào sessionStorage
  const handleLoginSuccess = (user: User) => {
    storeUser(user);
    setCurrentUser(user);
    if (isStaffUser(user)) {
      navigate('/admin');
    }
  };

  const handleLogout = () => {
    storeUser(null);
    setCurrentUser(null);
    navigate('/users');
  };

  // Token hết hạn hoặc không hợp lệ: đăng xuất và yêu cầu đăng nhập lại.
  useEffect(() => {
    const onExpired = () => {
      storeUser(null);
      setCurrentUser(null);
      alert('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.');
      setShowAuthModal(true);
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired);
  }, []);

  const handlePortalSwitch = (portal: PortalType) => {
    if (portal === 'admin' && !isAdminOrStaff) {
      setShowAuthModal(true);
      return;
    }
    if (portal === 'admin') navigate('/admin');
    else if (portal === 'classified') navigate('/classified');
    else navigate('/users');
  };

  // Bấm vào thẻ tin trong chat: mở đúng tin đó
  const handleOpenShare = async (ref: ShareRef) => {
    if (window.innerWidth < 900) setChatTarget(null); // màn hình hẹp: khung chat sẽ che nội dung
    if (ref.kind === 'post') {
      setPostToOpen(ref.id);
      navigate('/classified');
      return;
    }
    const detail: LostFoundDetail | null = ref.kind === 'lost'
      ? await jsonOr<LostReport[]>(apiFetch('/lost-reports'), []).then((list) => {
          const data = list.find((r) => r.LostReportID === ref.id);
          return data ? { type: 'lost', data } : null;
        })
      : await jsonOr<Item[]>(apiFetch('/items'), []).then((list) => {
          const data = list.find((i) => i.ItemID === ref.id);
          return data ? { type: 'item', data } : null;
        });
    if (!detail) {
      alert('Tin này không còn xem được.');
      return;
    }
    setDetailToOpen(detail);
    navigate('/users');
  };

  // Bấm vào thông báo: mở đúng tin liên quan nếu có, còn lại về trang đồ thất lạc.
  const handleOpenNotification = (notification: AppNotification) => {
    const type = notification.NotificationType || '';
    if (type.startsWith('CLASSIFIED_') && notification.RelatedID) {
      setPostToOpen(notification.RelatedID);
      navigate('/classified');
    } else if (/^(LOST_REPORT_|MATCH_FOUND)/.test(type) && notification.RelatedID) {
      handleOpenShare({ kind: 'lost', id: notification.RelatedID });
    } else if (/^(FOUND_REPORT_|ITEM_STORED|ITEM_CLAIM_CREATED|ITEM_HANDOVER)/.test(type) && notification.RelatedID) {
      handleOpenShare({ kind: 'item', id: notification.RelatedID });
    } else {
      navigate('/users');
    }
  };

  // Gửi một thao tác lên server; lỗi thì báo cho người dùng thay vì im lặng. Trả về true khi thành công.
  const runAction = async (request: () => Promise<Response>, errorMessage: string, successMessage?: string): Promise<boolean> => {
    try {
      const res = await request();
      if (!res.ok) {
        if (res.status !== 401) alert(await readErrorMessage(res, errorMessage));
        return false;
      }
      if (successMessage) alert(successMessage);
      await fetchData();
      return true;
    } catch (err) {
      console.error(errorMessage, err);
      alert('Không kết nối được tới máy chủ. Vui lòng thử lại.');
      return false;
    }
  };

  const toFormData = (data: Record<string, unknown>, images: File[]) => {
    const formData = new FormData();
    Object.entries(data).forEach(([key, value]) => {
      if (value !== null && value !== undefined) formData.append(key, String(value));
    });
    images.forEach((image) => formData.append('images', image));
    return formData;
  };

  // ==========================================
  // XỬ LÝ HÀNH ĐỘNG ĐỒ THẤT LẠC
  // ==========================================
  const handleAddLostReport = async (data: any) => {
    const { images = [], UserID: _ignored, ...report } = data;
    return runAction(
      () => apiFetch('/lost-reports', { method: 'POST', body: toFormData(report, images) }),
      'Không thể gửi báo mất đồ.',
      'Đã gửi báo mất đồ. Bài sẽ hiển thị công khai sau khi được duyệt.'
    );
  };

  const handleAddFoundReport = async (data: any) => {
    const { images = [], FoundByUserID: _ignored, ...item } = data;
    return runAction(
      () => apiFetch('/found-reports', { method: 'POST', body: toFormData(item, images) }),
      'Không thể gửi báo nhặt đồ.',
      isAdminOrStaff ? undefined : 'Đã gửi báo nhặt đồ. Tin sẽ hiển thị công khai sau khi được duyệt.'
    );
  };

  const handleApproveFoundReport = (id: number, status: 'APPROVED' | 'REJECTED') =>
    runAction(() => apiFetch(`/found-reports/${id}/status`, jsonBody('PUT', { Status: status })), 'Không thể duyệt tin báo nhặt.');

  const handleStoreItem = (itemId: number, storageLocationId: number) =>
    runAction(() => apiFetch(`/items/${itemId}/store`, jsonBody('PUT', { StorageLocationID: storageLocationId })), 'Không thể tiếp nhận đồ vào kho.');

  const handleSubmitClaim = (data: any) => {
    const { UserID: _ignored, ...claim } = data;
    return runAction(
      () => apiFetch('/claims', jsonBody('POST', claim)),
      'Không thể gửi yêu cầu nhận đồ.',
      'Đã gửi yêu cầu nhận đồ. Nhân viên sẽ xác minh và liên hệ với bạn.'
    );
  };

  const handleCompleteLostReport = (id: number) => {
    if (!window.confirm('Bạn đã nhận lại được đồ? Tin sẽ rời danh sách chung, chuyển vào "Tin Của Tôi" và không mở lại được.')) return;
    return runAction(() => apiFetch(`/lost-reports/${id}/complete`, { method: 'PUT' }), 'Không thể hoàn tất tin báo mất.', 'Đã hoàn tất. Bạn xem lại tin trong mục Tin Của Tôi, phần Đã kết thúc.');
  };

  // Ẩn / hiện lại / xóa tin của chính mình trong mục "Tin Của Tôi"
  const ownPostPath = (kind: 'lost' | 'item', id: number) => (kind === 'lost' ? `/lost-reports/${id}` : `/items/${id}`);

  const handleSetPostHidden = (kind: 'lost' | 'item', id: number, hidden: boolean) => {
    const question = hidden
      ? 'Ẩn tin này? Người khác sẽ không thấy tin nữa. Bạn xem lại trong "Tin Của Tôi", phần Đã kết thúc; muốn hiện lại thì tin cần được duyệt lại.'
      : 'Hiện lại tin này? Tin sẽ hiển thị sau khi được duyệt.';
    if (!window.confirm(question)) return;
    return runAction(() => apiFetch(`${ownPostPath(kind, id)}/visibility`, jsonBody('PUT', { Hidden: hidden })), 'Không thể ẩn hoặc hiện lại tin.');
  };

  const handleDeleteOwnPost = (kind: 'lost' | 'item', id: number) => {
    if (!window.confirm('Xóa hẳn tin này cùng ảnh? Việc này không hoàn tác được.')) return;
    return runAction(() => apiFetch(ownPostPath(kind, id), { method: 'DELETE' }), 'Không thể xóa tin.', 'Đã xóa tin.');
  };

  const handleHandoverItem = (id: number) => {
    if (!window.confirm('Bạn đã trả đồ cho chủ? Tin sẽ rời danh sách chung, chuyển vào "Tin Của Tôi" và không mở lại được.')) return;
    return runAction(() => apiFetch(`/items/${id}/handover`, { method: 'PUT' }), 'Không thể xác nhận đã trả đồ.', 'Cảm ơn bạn! Bạn xem lại tin trong mục Tin Của Tôi, phần Đã kết thúc.');
  };

  const handleApproveLostReport = (id: number, status: 'APPROVED' | 'REJECTED') =>
    runAction(() => apiFetch(`/lost-reports/${id}/status`, jsonBody('PUT', { Status: status })), 'Không thể duyệt bài báo mất.');

  const handleMoveItem = (id: number, storageLocationId: number) =>
    runAction(() => apiFetch(`/items/${id}`, jsonBody('PUT', { StorageLocationID: storageLocationId })), 'Không thể chuyển kho.');

  const handleCancelClaim = (id: number) => {
    if (!window.confirm('Bạn muốn hủy yêu cầu nhận đồ này?')) return;
    return runAction(() => apiFetch(`/claims/${id}/cancel`, { method: 'PUT' }), 'Không thể hủy yêu cầu nhận đồ.');
  };

  const handleConfirmReceived = (id: number, byStaff = false) => {
    const question = byStaff
      ? 'Bạn đã kiểm tra và chắc chắn chủ đồ đã nhận được đồ? Việc này không hoàn tác được.'
      : 'Bạn đã cầm đồ trên tay và đúng là đồ của bạn? Việc này không hoàn tác được.';
    if (!window.confirm(question)) return;
    return runAction(() => apiFetch(`/claims/${id}/confirm-received`, { method: 'PUT' }), 'Không thể xác nhận đã nhận đồ.', 'Đã ghi nhận trao trả hoàn tất.');
  };

  const handleReviewClaim = (id: number, status: 'APPROVED' | 'REJECTED', rejectionReason?: string, returnNotes?: string) =>
    runAction(
      () => apiFetch(`/claims/${id}/status`, jsonBody('PUT', { Status: status, RejectionReason: rejectionReason, ReturnNotes: returnNotes })),
      'Không thể xử lý yêu cầu nhận đồ.'
    );

  const handleAddCategory = (data: any) =>
    runAction(() => apiFetch('/categories', jsonBody('POST', data)), 'Không thể thêm danh mục.');

  const handleDeleteCategory = async (id: number) => {
    if (!window.confirm('Bạn có chắc chắn muốn xóa danh mục này?')) return;
    return runAction(() => apiFetch(`/categories/${id}`, { method: 'DELETE' }), 'Không thể xóa danh mục.');
  };

  const handleDeleteLocation = async (id: number) => {
    if (!window.confirm('Bạn có chắc chắn muốn xóa địa điểm này?')) return;
    return runAction(() => apiFetch(`/locations/${id}`, { method: 'DELETE' }), 'Không thể xóa địa điểm.');
  };

  const handleDeleteClassifiedCategory = async (id: number) => {
    if (!window.confirm('Bạn có chắc chắn muốn xóa danh mục rao vặt này?')) return;
    return runAction(() => apiFetch(`/classified-categories/${id}`, { method: 'DELETE' }), 'Không thể xóa danh mục rao vặt.');
  };

  const handleAddLocation = (data: any) =>
    runAction(() => apiFetch('/locations', jsonBody('POST', data)), 'Không thể thêm địa điểm.');

  // ==========================================
  // XỬ LÝ HÀNH ĐỘNG RAO VẶT (CLASSIFIEDS)
  // ==========================================
  const handleCreateClassifiedPost = (data: any) => {
    const { images = [], UserID: _ignored, ...postData } = data;
    return runAction(
      () => apiFetch('/classified-posts', { method: 'POST', body: toFormData(postData, images) }),
      'Không thể tạo bài đăng rao vặt.'
    );
  };

  const handleAssignClassifiedPost = (postId: number) =>
    runAction(() => apiFetch(`/classified-posts/${postId}/assign`, { method: 'PUT' }), 'Không thể nhận việc/giao dịch.');

  const handleCancelAssignClassifiedPost = (postId: number) =>
    runAction(() => apiFetch(`/classified-posts/${postId}/cancel-assign`, { method: 'PUT' }), 'Không thể hủy nhận việc.');

  const handleUpdateClassifiedStatus = (postId: number, status: string) =>
    runAction(() => apiFetch(`/classified-posts/${postId}/status`, jsonBody('PUT', { Status: status })), 'Không thể cập nhật trạng thái tin rao vặt.');

  const handleDeleteClassifiedPost = (postId: number) =>
    runAction(() => apiFetch(`/classified-posts/${postId}`, { method: 'DELETE' }), 'Không thể xóa bài đăng.', 'Đã xóa bài đăng.');

  const handleAddClassifiedComment = (postId: number, commentText: string) =>
    runAction(() => apiFetch(`/classified-posts/${postId}/comments`, jsonBody('POST', { CommentText: commentText })), 'Không thể gửi bình luận.');

  const handleDeleteClassifiedComment = (postId: number, commentId: number) =>
    runAction(() => apiFetch(`/classified-posts/${postId}/comments/${commentId}`, { method: 'DELETE' }), 'Không thể xóa bình luận.');

  const handleReportClassifiedPost = (postId: number, data: { reason: string; detailedReason: string }) =>
    runAction(
      () => apiFetch(`/classified-posts/${postId}/report`, jsonBody('POST', { Reason: data.detailedReason })),
      'Không thể gửi báo cáo vi phạm.',
      'Cảm ơn bạn! Báo cáo vi phạm đã được gửi tới Ban Quản Trị để xử lý.'
    );

  const handleAddClassifiedCategory = (data: any) =>
    runAction(() => apiFetch('/classified-categories', jsonBody('POST', data)), 'Không thể thêm danh mục rao vặt.');

  const handleResolveReport = (reportId: number, status: string, resolution: string) =>
    runAction(
      () => apiFetch(`/admin/reports/${reportId}/status`, jsonBody('PUT', { Status: status, Resolution: resolution })),
      'Không thể xử lý báo cáo.'
    );

  const isAdminRoute = location.pathname.startsWith('/admin');

  return (
    <div className="app-root">
      {!isAdminRoute && (
        <Navbar
          currentPortal={currentPortal}
          onPortalChange={handlePortalSwitch}
          pendingCount={adminStats.pendingLost + adminStats.pendingClaims}
          pendingClassifiedCount={adminStats.pendingClassified || classifiedPosts.filter(p => p.Status === 'PENDING').length}
          currentUser={currentUser}
          onOpenAuth={() => setShowAuthModal(true)}
          onLogout={handleLogout}
          onOpenNotification={handleOpenNotification}
          onNewNotification={fetchData}
        />
      )}

      <div className={isAdminRoute ? "" : "page-container"} style={isAdminRoute ? { height: '100vh' } : { minHeight: 'calc(100vh - 120px)' }}>
        <div className={isAdminRoute ? "" : "main-layout-container"} style={isAdminRoute ? { height: '100%' } : {}}>
          <main className={isAdminRoute ? "" : "main-content"} style={isAdminRoute ? { height: '100%' } : {}}>
            <Routes>
              <Route path="/" element={<Navigate to="/users" replace />} />
              <Route path="/admin" element={
                isAdminOrStaff ? (
                  <AdminDashboard
                    stats={adminStats}
                    lostReports={lostReports}
                    foundReports={foundReports}
                    items={items}
                    onApproveFoundReport={handleApproveFoundReport}
                    onStoreItem={handleStoreItem}
                    claims={claims}
                    categories={categories}
                    locations={locations}
                    storageLocations={storageLocations}
                    auditLogs={auditLogs}
                    userReports={userReports}
                    classifiedPosts={classifiedPosts}
                    classifiedCategories={classifiedCategories}
                    onApproveLostReport={handleApproveLostReport}
                    onMoveItem={handleMoveItem}
                    onReviewClaim={handleReviewClaim}
                    onConfirmReceived={(id) => handleConfirmReceived(id, true)}
                    onAddCategory={handleAddCategory}
                    onAddLocation={handleAddLocation}
                    onApproveClassifiedPost={handleUpdateClassifiedStatus}
                    onAddClassifiedCategory={handleAddClassifiedCategory}
                    onDeleteCategory={handleDeleteCategory}
                    onDeleteLocation={handleDeleteLocation}
                    onDeleteClassifiedCategory={handleDeleteClassifiedCategory}
                    onResolveReport={handleResolveReport}
                  />
                ) : (
                  <Navigate to="/users" replace />
                )
              } />
              <Route path="/classified" element={
                <ClassifiedPortal
                  posts={classifiedPosts}
                  categories={classifiedCategories}
                  locations={locations}
                  currentUser={currentUser}
                  onOpenAuth={() => setShowAuthModal(true)}
                  onCreatePost={handleCreateClassifiedPost}
                  onAssignPost={handleAssignClassifiedPost}
                  onCancelAssignPost={handleCancelAssignClassifiedPost}
                  onUpdateStatus={handleUpdateClassifiedStatus}
                  onDeletePost={handleDeleteClassifiedPost}
                  onAddComment={handleAddClassifiedComment}
                  onDeleteComment={handleDeleteClassifiedComment}
                  onReportPost={handleReportClassifiedPost}
                  onRefreshData={fetchData}
                  postToOpen={postToOpen}
                  onPostOpened={() => setPostToOpen(null)}
                  onOpenChat={(id, name) => setChatTarget({ id, name })}
                />
              } />
              <Route path="/users" element={
                <UserPortal
                  lostReports={lostReports}
                  items={items}
                  categories={categories}
                  locations={locations}
                  storageLocations={storageLocations}
                  matchSuggestions={currentUser ? matchSuggestions.filter(m => {
                    const report = lostReports.find(r => r.LostReportID === m.LostReportID);
                    return report && report.UserID === currentUser.UserID;
                  }) : []}
                  claims={currentUser ? claims.filter((c) => c.UserID === currentUser.UserID) : []}
                  currentUser={currentUser}
                  onOpenAuth={() => setShowAuthModal(true)}
                  onAddLostReport={handleAddLostReport}
                  onAddFoundReport={handleAddFoundReport}
                  onSubmitClaim={handleSubmitClaim}
                  onCancelClaim={handleCancelClaim}
                  onConfirmReceived={(id) => handleConfirmReceived(id)}
                  onCompleteLostReport={handleCompleteLostReport}
                  onHandoverItem={handleHandoverItem}
                  onSetPostHidden={handleSetPostHidden}
                  onDeleteOwnPost={handleDeleteOwnPost}
                  detailToOpen={detailToOpen}
                  onDetailOpened={() => setDetailToOpen(null)}
                  onOpenChat={(id, name) => setChatTarget({ id, name })}
                />
              } />
              <Route path="*" element={<Navigate to="/users" replace />} />
            </Routes>
          </main>
        </div>

        {!isAdminRoute && (
          <aside className="extra-info-sidebar">
            <ExtraInfoPanel />
          </aside>
        )}
      </div>

      {!isAdminRoute && <Footer />}

      {currentUser && (
        <ChatLauncher
          key={currentUser.UserID}
          currentUser={currentUser}
          target={chatTarget}
          onTargetChange={setChatTarget}
          shareCards={buildShareCards(classifiedPosts, lostReports, items)}
          onOpenShare={handleOpenShare}
          onRefreshShares={fetchData}
        />
      )}

      {showAuthModal && (
        <AuthModal
          onClose={() => setShowAuthModal(false)}
          onLoginSuccess={handleLoginSuccess}
        />
      )}
    </div>
  );
}

export default App;
