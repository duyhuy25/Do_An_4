import React, { useState } from 'react';
import { X, Tag, DollarSign, Calendar, Phone, MessageSquare, MapPin, Layers, Clock, AlertCircle } from 'lucide-react';
import { ClassifiedCategory, Location, ClassifiedPostType } from '../types';
import { ImagePicker } from './ImagePicker';

interface CreateClassifiedModalProps {
  categories: ClassifiedCategory[];
  locations: Location[];
  onClose: () => void;
  onSubmit: (data: any) => Promise<boolean>;
}

export const CreateClassifiedModal: React.FC<CreateClassifiedModalProps> = ({
  categories,
  locations,
  onClose,
  onSubmit
}) => {
  const [title, setTitle] = useState('');
  const [postType, setPostType] = useState<ClassifiedPostType>('DELIVERY');
  const [categoryId, setCategoryId] = useState<string>(categories[0]?.ClassifiedCategoryID?.toString() || '');
  const [locationId, setLocationId] = useState<string>('');
  const [isPriceNegotiable, setIsPriceNegotiable] = useState(false);
  const [price, setPrice] = useState<string>('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactZalo, setContactZalo] = useState('');
  const [deliveryDeadline, setDeliveryDeadline] = useState('');
  const [postExpiryDate, setPostExpiryDate] = useState('');
  const [description, setDescription] = useState('');
  const [images, setImages] = useState<File[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const postTypeOptions: { type: ClassifiedPostType; label: string; icon: string; desc: string }[] = [
    { type: 'DELIVERY', label: 'Nhờ ship / Giao đồ', icon: '🛵', desc: 'Nhờ chuyển đồ ăn, lấy hàng, giao tài liệu...' },
    { type: 'SERVICES', label: 'Dịch vụ sinh viên', icon: '🛠️', desc: 'Cung cấp dịch vụ giặt ủi, sửa máy tính...' },
    { type: 'HELP', label: 'Nhờ giúp đỡ', icon: '🤝', desc: 'Nhờ làm khảo sát, điểm danh hộ, chuyển phòng...' }
  ];

  const modalBodyRef = React.useRef<HTMLDivElement>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!title.trim()) {
      setErrorMsg('Vui lòng nhập tiêu đề bài đăng.');
      modalBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (!categoryId) {
      setErrorMsg('Vui lòng chọn danh mục công việc.');
      modalBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    try {
      setIsSubmitting(true);
      const sent = await onSubmit({
        Title: title.trim(),
        PostType: postType,
        ClassifiedCategoryID: Number(categoryId),
        LocationID: locationId ? Number(locationId) : null,
        Price: isPriceNegotiable || !price ? null : Number(price),
        ContactPhone: contactPhone.trim() || null,
        ContactZalo: contactZalo.trim() || null,
        DeliveryDeadline: deliveryDeadline || null,
        PostExpiryDate: postExpiryDate || null,
        Description: description.trim(),
        images
      });
      if (sent) onClose(); // gửi lỗi thì giữ nguyên nội dung đã nhập
    } catch (err: any) {
      setErrorMsg(err?.message || 'Có lỗi xảy ra khi đăng tin. Vui lòng thử lại.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-card" style={{ maxWidth: '680px' }}>
        <div className="modal-header">
          <div>
            <h2 className="modal-title">🛵 Tạo Đơn Nhờ Giao Việc</h2>
            <p style={{ color: '#94a3b8', fontSize: '0.85rem' }}>
              Tạo đơn nhờ giao vặt, hỗ trợ trong khuôn viên trường
            </p>
          </div>
          <button className="btn-close" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body" ref={modalBodyRef}>
            {errorMsg && (
              <div className="alert-box alert-error" style={{ marginBottom: '1rem' }}>
                <AlertCircle size={16} />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Removed Loại giao việc section as requested */}

            {/* Tiêu đề tin */}
            <div className="form-group">
              <label className="form-label">Tiêu đề bài viết <span className="text-rose">*</span></label>
              <input
                type="text"
                className="form-control"
                placeholder="VD: Pass sách Giáo trình Giải tích 1 còn mới 95%, Tặng bàn học gấp KTX..."
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={200}
                required
              />
            </div>

            {/* Danh mục & Vị trí */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
              <div className="form-group">
                <label className="form-label">
                  <Layers size={14} style={{ display: 'inline', marginRight: 4 }} />
                  Danh mục công việc <span className="text-rose">*</span>
                </label>
                <select
                  className="form-control"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  required
                >
                  {categories.map((c) => (
                    <option key={c.ClassifiedCategoryID} value={c.ClassifiedCategoryID}>
                      {c.CategoryName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">
                  <MapPin size={14} style={{ display: 'inline', marginRight: 4 }} />
                  Địa điểm giao dịch
                </label>
                <select
                  className="form-control"
                  value={locationId}
                  onChange={(e) => setLocationId(e.target.value)}
                >
                  <option value="">📍 Không chỉ định / Toàn trường</option>
                  {locations.map((l) => (
                    <option key={l.LocationID} value={l.LocationID}>
                      {l.LocationName} {l.Building ? `(${l.Building})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Giá tiền */}
            <div className="form-group">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                <label className="form-label" style={{ margin: 0 }}>
                  <DollarSign size={14} style={{ display: 'inline', marginRight: 2 }} />
                  Giá tiền (VNĐ)
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', color: '#38bdf8', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={isPriceNegotiable}
                    onChange={(e) => {
                      setIsPriceNegotiable(e.target.checked);
                      if (e.target.checked) setPrice('');
                    }}
                  />
                  <span>Thỏa thuận / Miễn phí / Không áp dụng</span>
                </label>
              </div>
              <input
                type="number"
                min="0"
                step="1"
                className="form-control"
                placeholder={isPriceNegotiable ? 'Thỏa thuận / Miễn phí' : 'VD: 150000'}
                value={price}
                disabled={isPriceNegotiable}
                onChange={(e) => setPrice(e.target.value)}
              />
              {price && !isPriceNegotiable && (
                <div style={{ fontSize: '0.8rem', color: '#10b981', marginTop: '4px', fontWeight: 600 }}>
                  💰 {Number(price).toLocaleString('vi-VN')} VNĐ
                </div>
              )}
            </div>

            {/* Liên hệ Zalo & SĐT */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
              <div className="form-group">
                <label className="form-label">
                  <Phone size={14} style={{ display: 'inline', marginRight: 4 }} />
                  Số điện thoại liên hệ
                </label>
                <input
                  type="tel"
                  className="form-control"
                  placeholder="VD: 0912345678"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label className="form-label">
                  <MessageSquare size={14} style={{ display: 'inline', marginRight: 4 }} />
                  Zalo liên hệ (SĐT hoặc Link)
                </label>
                <input
                  type="text"
                  className="form-control"
                  placeholder="VD: 0912345678"
                  value={contactZalo}
                  onChange={(e) => setContactZalo(e.target.value)}
                />
              </div>
            </div>

            {/* Hạn giao việc & Hạn hiển thị */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
              <div className="form-group">
                <label className="form-label">
                  <Clock size={14} style={{ display: 'inline', marginRight: 4 }} />
                  Hạn hoàn thành giao dịch
                </label>
                <input
                  type="datetime-local"
                  className="form-control"
                  value={deliveryDeadline}
                  onChange={(e) => setDeliveryDeadline(e.target.value)}
                />
                <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                  Thời hạn dự kiến để hai bên hoàn tất giao dịch
                </span>
              </div>

              <div className="form-group">
                <label className="form-label">
                  <Calendar size={14} style={{ display: 'inline', marginRight: 4 }} />
                  Hạn đăng tải / hiển thị tin
                </label>
                <input
                  type="datetime-local"
                  className="form-control"
                  value={postExpiryDate}
                  onChange={(e) => setPostExpiryDate(e.target.value)}
                />
                <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                  Tin sẽ tự động chuyển sang HẾT HẠN khi qua ngày này
                </span>
              </div>
            </div>

            {/* Mô tả chi tiết */}
            <div className="form-group">
              <label className="form-label">Mô tả chi tiết tin đăng</label>
              <textarea
                className="form-control"
                rows={3}
                placeholder="Mô tả tình trạng món đồ, thông tin sản phẩm và thời gian có thể giao nhận..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            {/* Hình ảnh */}
            <div className="form-group">
              <label className="form-label">Hình ảnh sản phẩm / bài viết (Tối đa 10 ảnh)</label>
              <ImagePicker files={images} onChange={setImages} />
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={isSubmitting}>
              Hủy bỏ
            </button>
            <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
              {isSubmitting ? 'Đang gửi bài...' : '🚀 Gửi bài đăng (Chờ duyệt)'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
