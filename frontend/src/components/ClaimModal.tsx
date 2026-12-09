import React, { useState } from 'react';
import { X, Send, ShieldCheck, MapPin } from 'lucide-react';
import { Item } from '../types';

interface ClaimModalProps {
  item: Item;
  onClose: () => void;
  onSubmit: (data: any) => void;
}

export const ClaimModal: React.FC<ClaimModalProps> = ({ item, onClose, onSubmit }) => {
  const [claimReason, setClaimReason] = useState('');
  const [evidence, setEvidence] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!evidence.trim()) return;

    onSubmit({
      ItemID: item.ItemID,
      ClaimReason: claimReason,
      OwnershipEvidence: evidence
    });
  };

  const isHeldByFinder = item.Status === 'FOUND';

  return (
    <div className="modal-overlay">
      <div className="modal-card">
        <div className="modal-header">
          <h2>📩 Gửi Yêu Cầu Nhận Lại Đồ Thất Lạc</h2>
          <button className="modal-close-btn" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div style={{ background: 'rgba(99, 102, 241, 0.1)', padding: '1rem', borderRadius: '8px', marginBottom: '1.25rem', border: '1px solid rgba(99, 102, 241, 0.3)' }}>
              <div style={{ fontWeight: 700, fontSize: '0.9rem', color: '#a5b4fc' }}>Vật phẩm đang yêu cầu nhận:</div>
              <div style={{ fontWeight: 800, fontSize: '1.1rem', color: '#fff', marginTop: '0.2rem' }}>{item.ItemName}</div>
              <div style={{ fontSize: '0.8rem', color: '#94a3b8', marginTop: '0.3rem', display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
                <span>Mã theo dõi: <strong style={{ color: '#38bdf8' }}>{item.TrackingCode}</strong></span>
                <span>Vị trí nhặt: <strong style={{ color: '#f8fafc' }}>{item.LocationName || 'Chưa rõ'}</strong></span>
              </div>
              <div style={{ marginTop: '0.5rem', paddingTop: '0.5rem', borderTop: '1px solid rgba(255,255,255,0.08)', fontSize: '0.82rem' }}>
                {isHeldByFinder ? (
                  <span style={{ color: '#fbbf24', fontWeight: 600 }}>
                    👤 Hiện trạng: <strong>Người tìm thấy đang tự giữ đồ</strong> {item.FinderName ? `(${item.FinderName})` : ''}
                  </span>
                ) : (
                  <span style={{ color: '#34d399', fontWeight: 600 }}>
                    🏢 Hiện trạng: <strong>Đang lưu kho: {item.StorageName || 'Kho bảo vệ trường'}</strong>
                  </span>
                )}
              </div>
            </div>

            <div className="form-group full-width">
              <label>Lý do xin nhận lại món đồ</label>
              <input
                type="text"
                className="form-control"
                placeholder="Ví dụ: Đây là món đồ em đã đánh rơi tại Căng tin ngày 29/08..."
                value={claimReason}
                onChange={(e) => setClaimReason(e.target.value)}
              />
            </div>

            <div className="form-group full-width">
              <label>Bằng chứng xác minh quyền sở hữu *</label>
              <textarea
                className="form-control"
                placeholder="Cung cấp đặc điểm bí mật, số IMEI, hóa đơn, giấy tờ tùy thân bên trong ví, mật khẩu mở khóa, hình ảnh đã chụp trước đây..."
                value={evidence}
                onChange={(e) => setEvidence(e.target.value)}
                required
              />
              <span style={{ fontSize: '0.75rem', color: '#94a3b8', marginTop: '0.3rem', display: 'block' }}>
                {isHeldByFinder
                  ? '* Thông tin xác minh sẽ được Ban Quản Trị và người tìm thấy đối chiếu để kết nối trao trả trực tiếp cho bạn.'
                  : '* Thông tin này sẽ được Ban quản trị/Phòng CTSV đối chiếu trước khi hẹn gặp bạn tại kho để bàn giao trao trả.'}
              </span>
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Hủy
            </button>
            <button type="submit" className="btn btn-primary">
              <Send size={16} /> Gửi Xác Minh Nhận Đồ
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
