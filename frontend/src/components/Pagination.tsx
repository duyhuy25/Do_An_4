import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PaginationProps {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
}

// Danh sách số trang cần hiện: luôn có trang đầu, trang cuối và các trang quanh trang hiện tại.
function visiblePages(page: number, totalPages: number): (number | string)[] {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const start = Math.max(2, Math.min(page - 1, totalPages - 4));
  const end = Math.min(totalPages - 1, Math.max(page + 1, 5));
  const pages: (number | string)[] = [1];
  if (start > 2) pages.push('left');
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < totalPages - 1) pages.push('right');
  pages.push(totalPages);
  return pages;
}

export const Pagination: React.FC<PaginationProps> = ({ page, totalPages, onChange }) => {
  if (totalPages <= 1) return null;
  return (
    <nav className="pagination" aria-label="Phân trang">
      <button type="button" className="page-btn" disabled={page === 1} onClick={() => onChange(page - 1)} aria-label="Trang trước">
        <ChevronLeft size={16} />
      </button>
      {visiblePages(page, totalPages).map((p) =>
        typeof p === 'number' ? (
          <button
            type="button"
            key={p}
            className={`page-btn ${p === page ? 'active' : ''}`}
            aria-current={p === page ? 'page' : undefined}
            onClick={() => onChange(p)}
          >
            {p}
          </button>
        ) : (
          <span key={p} className="page-ellipsis">...</span>
        )
      )}
      <button type="button" className="page-btn" disabled={page === totalPages} onClick={() => onChange(page + 1)} aria-label="Trang sau">
        <ChevronRight size={16} />
      </button>
    </nav>
  );
};

// Cắt danh sách theo trang. resetKey đổi (ví dụ đổi bộ lọc) thì quay về trang 1.
export function usePagination<T>(list: T[], pageSize: number, resetKey = '') {
  const [rawPage, setPage] = useState(1);
  useEffect(() => setPage(1), [resetKey]);
  const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
  const page = Math.min(rawPage, totalPages);
  return {
    rows: list.slice((page - 1) * pageSize, page * pageSize),
    pager: { page, totalPages, onChange: setPage }
  };
}

// Đếm số cột thật của lưới thẻ để mỗi trang luôn vừa đủ số hàng, kể cả khi đổi cỡ màn hình.
export function useGridColumns() {
  const [grid, setGrid] = useState<HTMLElement | null>(null);
  const [columns, setColumns] = useState(3);
  const gridRef = useCallback((element: HTMLElement | null) => setGrid(element), []);
  useEffect(() => {
    if (!grid) return;
    const measure = () => setColumns(Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(' ').length));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    return () => observer.disconnect();
  }, [grid]);
  const scrollToGrid = () => grid?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return { gridRef, columns, scrollToGrid };
}
