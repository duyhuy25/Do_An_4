import { sql, config } from '../config/db';
import { notifyUser } from './notifications';

/**
 * Tạo gợi ý trùng khớp giữa báo mất (đã duyệt) và đồ nhặt được (đã xác minh).
 *
 * Điều kiện bắt buộc: cùng danh mục, đồ không được nhặt trước thời điểm mất quá 1 ngày,
 * người báo mất không phải chính người nhặt, và cặp này chưa từng được gợi ý.
 *
 * Điểm (tối đa 100):
 *   50  cùng danh mục
 *   +30 cùng địa điểm
 *   +20 nhặt được trong vòng 3 ngày sau khi mất (+10 nếu trong vòng 14 ngày)
 *
 * Truyền itemId để quét một món đồ mới, hoặc lostReportId để quét một báo mất mới.
 */
export async function generateMatchSuggestions(filter: { itemId?: number; lostReportId?: number }): Promise<number> {
  const pool = await sql.connect(config);
  const result = await pool.request()
    .input('ItemID', sql.Int, filter.itemId ?? null)
    .input('LostReportID', sql.Int, filter.lostReportId ?? null)
    .query(`
      WITH Candidates AS (
        SELECT lr.LostReportID, i.ItemID, c.CategoryName, l.LocationName,
               CASE WHEN lr.LocationID IS NOT NULL AND lr.LocationID = i.LocationID THEN 1 ELSE 0 END AS SameLocation,
               CASE WHEN DATEDIFF(DAY, lr.LostDate, i.FoundDate) < 0 THEN 0
                    ELSE DATEDIFF(DAY, lr.LostDate, i.FoundDate) END AS DaysApart
        FROM LostReports lr
        INNER JOIN Items i ON i.CategoryID = lr.CategoryID
        INNER JOIN Categories c ON c.CategoryID = i.CategoryID
        LEFT JOIN Locations l ON l.LocationID = i.LocationID
        LEFT JOIN FoundReports fr ON fr.ItemID = i.ItemID
        WHERE lr.Status = 'APPROVED'
          AND i.Status IN ('FOUND', 'RECEIVED', 'STORED', 'VERIFYING')
          AND (fr.FoundReportID IS NULL OR fr.Status IN ('APPROVED', 'RECEIVED'))
          AND i.FoundDate >= DATEADD(DAY, -1, lr.LostDate)
          AND lr.UserID <> ISNULL(fr.FoundByUserID, -1)
          AND (@ItemID IS NULL OR i.ItemID = @ItemID)
          AND (@LostReportID IS NULL OR lr.LostReportID = @LostReportID)
          AND NOT EXISTS (
            SELECT 1 FROM MatchSuggestions ms
            WHERE ms.LostReportID = lr.LostReportID AND ms.ItemID = i.ItemID
          )
      )
      INSERT INTO MatchSuggestions (LostReportID, ItemID, MatchScore, Reason, Status, CreatedAt)
      OUTPUT INSERTED.LostReportID, INSERTED.ItemID
      SELECT LostReportID, ItemID,
             50 + SameLocation * 30
                + CASE WHEN DaysApart <= 3 THEN 20 WHEN DaysApart <= 14 THEN 10 ELSE 0 END,
             N'Cùng danh mục (' + CategoryName + N')'
                + CASE WHEN SameLocation = 1 THEN N', cùng khu vực (' + ISNULL(LocationName, N'') + N')' ELSE N'' END
                + N', nhặt được sau ' + CAST(DaysApart AS NVARCHAR(10)) + N' ngày kể từ lúc mất',
             'PENDING', SYSDATETIME()
      FROM Candidates
    `);

  // Báo cho chủ bài báo mất, mỗi bài một thông báo dù có nhiều món khớp.
  const lostReportIds = [...new Set(result.recordset.map((row) => row.LostReportID as number))];
  for (const lostReportId of lostReportIds) {
    const owner = (await pool.request().input('LostReportID', sql.Int, lostReportId)
      .query('SELECT UserID, Title FROM LostReports WHERE LostReportID = @LostReportID')).recordset[0];
    const count = result.recordset.filter((row) => row.LostReportID === lostReportId).length;
    await notifyUser({
      userId: owner.UserID,
      title: 'Tìm thấy món đồ có thể là của bạn',
      message: `Có ${count} món đồ khớp với bài "${owner.Title}". Xem trong mục Gợi Ý Trùng Khớp.`,
      type: 'MATCH_FOUND',
      relatedId: lostReportId
    });
  }
  return result.recordset.length;
}
