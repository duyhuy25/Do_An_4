import React, { useState } from 'react';
import { X, PackageCheck, Handshake, ShieldAlert } from 'lucide-react';
import { Category, Location, StorageLocation } from '../types';
import { ImagePicker } from './ImagePicker';
import { nowForInput } from '../dates';

interface ReportFoundModalProps {
  categories: Category[];
  locations: Location[];
  storageLocations: StorageLocation[];
  onClose: () => void;
  onSubmit: (data: any) => void;
}

export const ReportFoundModal: React.FC<ReportFoundModalProps> = ({
  categories,
  locations,
  storageLocations,
  onClose,
  onSubmit
}) => {
  const [itemName, setItemName] = useState('');
  const [categoryId, setCategoryId] = useState(categories[0]?.CategoryID || 1);
  const [locationId, setLocationId] = useState(locations[0]?.LocationID || 1);
  const [custodyType, setCustodyType] = useState<'FINDER' | 'WAREHOUSE'>('FINDER');
  const [storageLocationId, setStorageLocationId] = useState(storageLocations[0]?.StorageLocationID || 1);
  const [foundDate, setFoundDate] = useState(nowForInput);
  const [features, setFeatures] = useState('');
  const [description, setDescription] = useState('');
  const [images, setImages] = useState<File[]>([]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemName.trim()) return;

    onSubmit({
      CategoryID: categoryId,
      LocationID: locationId,
      StorageLocationID: custodyType === 'WAREHOUSE' ? storageLocationId : null,
      CustodyType: custodyType,
      Status: custodyType === 'WAREHOUSE' ? 'STORED' : 'FOUND',
      ItemName: itemName,
      Description: description,
      IdentifyingFeatures: features,
      FoundDate: foundDate,
      images
    });
  };

  return (
    <div className="modal-overlay">
      <div className="modal-card">
        <div className="modal-header">
          <h2>🎁 Báo Nhặt Đồ Thất Lạc</h2>
          <button className="modal-close-btn" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            {/* Chọn hiện trạng cất giữ */}
            <div className="form-group full-width">
              <label style={{ fontSize: '0.9rem', fontWeight: 700, marginBottom: '0.5rem', display: 'block' }}>
                Hiện trạng cất giữ vật phẩm hiện tại *
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div
                  onClick={() => setCustodyType('FINDER')}
                  style={{
                    padding: '0.9rem 1rem',
                    borderRadius: '10px',
                    border: custodyType === 'FINDER' ? '2px solid #6366f1' : '1px solid rgba(255,255,255,0.1)',
                    background: custodyType === 'FINDER' ? 'rgba(99, 102, 241, 0.12)' : 'rgba(255,255,255,0.02)',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700, color: custodyType === 'FINDER' ? '#818cf8' : '#f8fafc' }}>
                    <input
                      type="radio"
                      name="custody"
                      checked={custodyType === 'FINDER'}
                      onChange={() => setCustodyType('FINDER')}
                      style={{ accentColor: '#6366f1' }}
                    />
                    <span>👤 Tôi đang tự giữ đồ</span>
                  </div>
                  <p style={{ fontSize: '0.75rem', color: '#94a3b8', marginTop: '0.35rem', marginLeft: '1.4rem' }}>
                    Trạng thái: <strong style={{ color: '#fbbf24' }}>FOUND</strong> (Tạm giữ, người mất có thể nhắn tin hẹn gặp trao trả).
                  </p>
                </div>

                <div
                  onClick={() => setCustodyType('WAREHOUSE')}
                  style={{
                    padding: '0.9rem 1rem',
                    borderRadius: '10px',
                    border: custodyType === 'WAREHOUSE' ? '2px solid #10b981' : '1px solid rgba(255,255,255,0.1)',
                    background: custodyType === 'WAREHOUSE' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(255,255,255,0.02)',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700, color: custodyType === 'WAREHOUSE' ? '#34d399' : '#f8fafc' }}>
                    <input
                      type="radio"
                      name="custody"
                      checked={custodyType === 'WAREHOUSE'}
                      onChange={() => setCustodyType('WAREHOUSE')}
                      style={{ accentColor: '#10b981' }}
                    />
                    <span>🏢 Đã bàn giao nộp vào kho</span>
                  </div>
                  <p style={{ fontSize: '0.75rem', color: '#94a3b8', marginTop: '0.35rem', marginLeft: '1.4rem' }}>
                    Trạng thái: <strong style={{ color: '#34d399' }}>STORED</strong> (Đã nộp tại Phòng Bảo vệ / Quản trị trường).
                  </p>
                </div>
              </div>
            </div>

            {custodyType === 'FINDER' ? (
              <div style={{ background: 'rgba(245, 158, 11, 0.1)', border: '1px solid rgba(245, 158, 11, 0.3)', borderRadius: '8px', padding: '0.75rem 1rem', color: '#fbbf24', fontSize: '0.82rem', marginBottom: '1rem', display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                <ShieldAlert size={18} style={{ flexShrink: 0 }} />
                <div>
                  <strong>Bạn đang tự giữ đồ (Status = 'FOUND'):</strong> Không cần chọn kho lưu trữ. Hệ thống sẽ hiển thị thông tin để chủ nhân nhắn tin hoặc liên hệ bạn đối chiếu trao trả, hoặc bạn có thể mang nộp cho Ban Bảo vệ sau.
                </div>
              </div>
            ) : null}

            <div className="form-group full-width">
              <label>Tên món đồ nhặt được *</label>
              <input
                type="text"
                className="form-control"
                placeholder="Ví dụ: Chùm chìa khóa Honda có móc gấu đỏ"
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                required
              />
            </div>

            <div className="form-grid">
              <div className="form-group">
                <label>Danh mục đồ vật *</label>
                <select
                  className="form-control"
                  value={categoryId}
                  onChange={(e) => setCategoryId(Number(e.target.value))}
                >
                  {categories.map((c) => (
                    <option key={c.CategoryID} value={c.CategoryID}>
                      {c.CategoryName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label>Nơi nhặt được *</label>
                <select
                  className="form-control"
                  value={locationId}
                  onChange={(e) => setLocationId(Number(e.target.value))}
                >
                  {locations.map((l) => (
                    <option key={l.LocationID} value={l.LocationID}>
                      {l.LocationName} ({l.Building})
                    </option>
                  ))}
                </select>
              </div>

              {custodyType === 'WAREHOUSE' && (
                <div className="form-group">
                  <label>Bàn giao lưu tại kho *</label>
                  <select
                    className="form-control"
                    value={storageLocationId}
                    onChange={(e) => setStorageLocationId(Number(e.target.value))}
                    required
                  >
                    {storageLocations.map((s) => (
                      <option key={s.StorageLocationID} value={s.StorageLocationID}>
                        {s.StorageName} ({s.LocationDescription})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="form-group">
                <label>Thời gian nhặt được</label>
                <input
                  type="datetime-local"
                  className="form-control"
                  value={foundDate}
                  onChange={(e) => setFoundDate(e.target.value)}
                />
              </div>
            </div>

            <div className="form-group full-width">
              <label>Đặc điểm bảo mật / Chi tiết vật phẩm</label>
              <input
                type="text"
                className="form-control"
                placeholder="Thông tin giúp kiểm chứng chủ sở hữu (vết xước, mật khẩu, chi tiết ẩn...)"
                value={features}
                onChange={(e) => setFeatures(e.target.value)}
              />
            </div>

            <div className="form-group full-width">
              <label>Mô tả chi tiết</label>
              <textarea
                className="form-control"
                placeholder="Ghi chú hoàn cảnh nhặt đồ, vị trí cụ thể, cách thức liên hệ..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="form-group full-width">
              <label>Ảnh chụp đồ vật</label>
              <ImagePicker files={images} onChange={setImages} />
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Hủy bỏ
            </button>
            <button type="submit" className="btn btn-emerald">
              {custodyType === 'FINDER' ? (
                <>
                  <Handshake size={16} /> Đăng Tin Báo Nhặt (Tự Giữ - FOUND)
                </>
              ) : (
                <>
                  <PackageCheck size={16} /> Báo Nhặt & Lưu Kho (STORED)
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
