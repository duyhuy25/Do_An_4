import { sql } from '../config/db';
import { HttpError, assertActive } from '../utils/http';

// Đồ đang thực sự nằm trong kho. Tin nộp kho chưa duyệt hoặc bị từ chối thì chưa tính.
export const STORED_ITEM_COUNT = `
  SELECT COUNT(*) FROM Items i
  WHERE i.StorageLocationID = s.StorageLocationID
    AND i.Status IN ('RECEIVED', 'STORED', 'VERIFYING')
    AND NOT EXISTS (SELECT 1 FROM FoundReports fr WHERE fr.ItemID = i.ItemID AND fr.Status IN ('PENDING', 'REJECTED'))
`;

// Khóa dòng của kho đến hết transaction để hai người không cùng nhập vào chỗ trống cuối cùng.
export async function assertStorageHasRoom(newRequest: () => sql.Request, storageLocationId: number) {
  await assertActive(newRequest, 'StorageLocations', storageLocationId);
  const result = await newRequest().input('StorageLocationID', sql.Int, storageLocationId).query(`
    SELECT s.StorageName, s.Capacity, (${STORED_ITEM_COUNT}) AS Quantity
    FROM StorageLocations s WITH (UPDLOCK, HOLDLOCK)
    WHERE s.StorageLocationID = @StorageLocationID
  `);
  const storage = result.recordset[0];
  if (storage.Capacity !== null && storage.Quantity >= storage.Capacity) {
    throw new HttpError(409, `${storage.StorageName} đã đầy (${storage.Quantity}/${storage.Capacity}). Vui lòng chọn kho khác.`);
  }
}
