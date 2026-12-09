import React, { useState } from 'react';
import { X, AlertTriangle, Send } from 'lucide-react';

interface ReportViolationModalProps {
  postId?: number;
  postTitle?: string;
  onClose: () => void;
  onSubmit: (data: { reason: string; detailedReason: string }) => Promise<void> | void;
}

export const ReportViolationModal: React.FC<ReportViolationModalProps> = ({
  postId,
  postTitle,
  onClose,
  onSubmit
}) => {
  const [reasonCategory, setReasonCategory] = useState('Lừa đảo / Gian lận');
  const [detailedReason, setDetailedReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const reasons = [
    'Lừa đảo / Gian lận thông tin hoặc tiền bạc',
    'Nội dung spam, quảng cáo lặp lại nhiều lần',
    'Hàng cấm / Vi phạm nội quy trường học & KTX',
    'Thông tin sai lệch hoặc xúc phạm người khác',
    'Lý do khác'
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailedReason.trim()) return;

    try {
      setIsSubmitting(true);
      const combinedReason = `[${reasonCategory}] ${detailedReason.trim()}`;
      await onSubmit({ reason: reasonCategory, detailedReason: combinedReason });
      onClose();
    } catch (err) {
      console.error(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-card" style={{ maxWidth: '520px' }}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <div style={{
              width: 36, height: 36, borderRadius: '50%',
              backgroundColor: 'rgba(244, 63, 94, 0.2)',
              color: '#f43f5e', display: 'flex', alignItems: 'center', justifyContent: 'center'
            }}>
              <AlertTriangle size={20} />
            </div>
            <div>
              <h2 className="modal-title" style={{ color: '#f43f5e' }}>Báo Cáo Vi Phạm</h2>
              <p style={{ color: '#94a3b8', fontSize: '0.8rem' }}>
                {postTitle ? `Bài đăng: "${postTitle}"` : `Đối tượng #${postId}`}
              </p>
            </div>
          </div>
          <button className="btn-close" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label className="form-label">Lý do báo cáo vi phạm <span className="text-rose">*</span></label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {reasons.map((r) => (
                  <label
                    key={r}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.6rem',
                      padding: '0.6rem 0.8rem',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      border: reasonCategory === r ? '1px solid #f43f5e' : '1px solid rgba(255, 255, 255, 0.08)',
                      backgroundColor: reasonCategory === r ? 'rgba(244, 63, 94, 0.12)' : 'rgba(255, 255, 255, 0.02)'
                    }}
                  >
                    <input
                      type="radio"
                      name="violationReason"
                      checked={reasonCategory === r}
                      onChange={() => setReasonCategory(r)}
                    />
                    <span style={{ fontSize: '0.875rem', color: reasonCategory === r ? '#fff' : '#cbd5e1' }}>
                      {r}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">Mô tả cụ thể vi phạm <span className="text-rose">*</span></label>
              <textarea
                className="form-control"
                rows={3}
                placeholder="Vui lòng cung cấp thêm bằng chứng hoặc chi tiết vi phạm để ban quản trị xử lý nhanh chóng..."
                value={detailedReason}
                onChange={(e) => setDetailedReason(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={isSubmitting}>
              Hủy
            </button>
            <button
              type="submit"
              className="btn btn-rose"
              disabled={isSubmitting || !detailedReason.trim()}
            >
              <Send size={16} /> {isSubmitting ? 'Đang gửi...' : 'Gửi báo cáo vi phạm'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
