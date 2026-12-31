import React from 'react';
import { Search, ShoppingBag, ShieldCheck, LogIn, LogOut, PackageSearch, Sparkles } from 'lucide-react';
import { NotificationBell } from './NotificationBell';
import { AppNotification, User } from '../types';

export type PortalType = 'lost' | 'classified' | 'admin';

interface NavbarProps {
  currentPortal: PortalType;
  onPortalChange: (portal: PortalType) => void;
  pendingCount?: number;
  pendingClassifiedCount?: number;
  currentUser: User | null;
  onOpenAuth: () => void;
  onLogout: () => void;
  onOpenNotification: (notification: AppNotification) => void;
  onNewNotification: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentPortal,
  onPortalChange,
  pendingCount = 0,
  pendingClassifiedCount = 0,
  currentUser,
  onOpenAuth,
  onLogout,
  onOpenNotification,
  onNewNotification
}) => {
  const isAdminOrStaff = currentUser && (
    currentUser.RoleName === 'Admin' ||
    currentUser.RoleName === 'Staff' ||
    currentUser.RoleID === 3 ||
    currentUser.RoleID === 2
  );

  const totalAdminPending = pendingCount + pendingClassifiedCount;

  return (
    <header className="app-header">
      <div className="header-container">
        {/* Logo & Slogan */}
        <div className="brand-logo" onClick={() => onPortalChange('lost')}>
          <div className="logo-icon">
            <Search size={20} />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <span>CampusHub UTEHY</span>
              <span style={{
                backgroundColor: 'rgba(99, 102, 241, 0.25)',
                color: '#818cf8',
                fontSize: '0.65rem',
                fontWeight: 700,
                padding: '2px 6px',
                borderRadius: '10px'
              }}>
                v2.0
              </span>
            </div>
            <div style={{ fontSize: '0.72rem', color: '#94a3b8', fontWeight: 500 }}>
              Đồ Thất Lạc & Rao Vặt Sinh Viên
            </div>
          </div>
        </div>

        {/* Main Navigation Portals */}
        <div className="portal-switcher">
          <button
            className={`portal-btn ${currentPortal === 'lost' ? 'active' : ''}`}
            onClick={() => onPortalChange('lost')}
          >
            <PackageSearch size={16} />
            <span>Đồ Thất Lạc</span>
          </button>

          <button
            className={`portal-btn ${currentPortal === 'classified' ? 'active' : ''}`}
            onClick={() => onPortalChange('classified')}
          >
            <ShoppingBag size={16} />
            <span>Nhờ Giao Việc & Mua Hộ</span>
            {pendingClassifiedCount > 0 && isAdminOrStaff && (
              <span className="badge-count badge-amber" style={{ marginLeft: 3 }}>
                {pendingClassifiedCount}
              </span>
            )}
          </button>

          {isAdminOrStaff && (
            <button
              className={`portal-btn ${currentPortal === 'admin' ? 'active' : ''}`}
              onClick={() => onPortalChange('admin')}
            >
              <ShieldCheck size={16} />
              <span>Quản Trị</span>
              {totalAdminPending > 0 && (
                <span className="badge-count badge-amber" style={{ marginLeft: 4 }}>
                  {totalAdminPending}
                </span>
              )}
            </button>
          )}
        </div>

        {/* User Account Controls */}
        <div className="header-user" style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          {currentUser ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <NotificationBell key={currentUser.UserID} onOpen={onOpenNotification} onNew={onNewNotification} />
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '0.875rem', fontWeight: 700, color: '#fff' }}>
                  {currentUser.FullName}
                </div>
                <div style={{ fontSize: '0.75rem', color: isAdminOrStaff ? '#fbbf24' : '#38bdf8', fontWeight: 600 }}>
                  {isAdminOrStaff ? `⚙️ ${currentUser.RoleName}` : `🎓 Sinh viên ${currentUser.StudentCode ? `[${currentUser.StudentCode}]` : ''}`}
                </div>
              </div>
              <button className="btn btn-secondary btn-sm" onClick={onLogout} title="Đăng xuất">
                <LogOut size={16} />
              </button>
            </div>
          ) : (
            <button className="btn btn-primary btn-sm" onClick={onOpenAuth}>
              <LogIn size={16} /> Đăng Nhập / Đăng Ký
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
