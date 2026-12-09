import { sql, config } from '../config/db';

async function resetAndSeed() {
  console.log('🔄 Đang dọn dẹp dữ liệu cũ không liên quan đến Giao vặt...');
  try {
    const pool = await sql.connect(config);

    // 1. Xóa toàn bộ dữ liệu rao vặt cũ (Cascade delete sẽ xóa luôn Comments và Images nếu có set, nhưng để chắc ăn ta xóa thủ công)
    await pool.request().query(`
      DELETE FROM Reports WHERE PostID IS NOT NULL;
      DELETE FROM ClassifiedComments;
      DELETE FROM ClassifiedImages;
      DELETE FROM ClassifiedPosts;
      DELETE FROM ClassifiedCategories;
    `);

    console.log('🧹 Đã xóa sạch bài đăng cũ. Bắt đầu tạo mới dữ liệu Giao Vặt chuẩn...');

    // 2. Thêm Danh mục chuẩn cho Giao Vặt
    const categoriesData = [
      { name: 'Giao nhận đồ ăn / Nước uống', desc: 'Nhờ mua hoặc ship cơm, trà sữa, đồ ăn vặt...' },
      { name: 'Chuyển phát tài liệu', desc: 'Lấy hộ sách, tài liệu quán photo, bưu phẩm...' },
      { name: 'Đi chợ / Mua đồ hộ', desc: 'Nhờ mua đồ tạp hóa, văn phòng phẩm...' },
      { name: 'Dịch vụ KTX', desc: 'Giặt ủi, dọn phòng, bưng bê chuyển đồ...' },
      { name: 'Khác (Sự kiện, Điểm danh hộ)', desc: 'Các công việc vặt khác...' }
    ];

    let catIds: number[] = [];
    for (const cat of categoriesData) {
      const insertCat = await pool.request()
        .input('CategoryName', sql.NVarChar(100), cat.name)
        .input('Description', sql.NVarChar(255), cat.desc)
        .query(`INSERT INTO ClassifiedCategories (CategoryName, Description, IsActive, CreatedAt) OUTPUT INSERTED.ClassifiedCategoryID VALUES (@CategoryName, @Description, 1, SYSDATETIME())`);
      catIds.push(insertCat.recordset[0].ClassifiedCategoryID);
    }

    // 3. Thêm Bài đăng thuần Giao Vặt
    const postsData = [
      {
        userId: 2, catId: catIds[0], locId: 7, // Tòa A
        title: 'Nhờ mua suất cơm rang cổng trường ship qua Tòa A',
        desc: 'Mình đang kẹt trên Thư viện Tòa A chưa xuống được, bạn nào tiện đi ăn mua giúp mình 1 suất cơm rang dưa bò mang lên Thư viện với nhé. Tiền cơm mình chuyển khoản.',
        price: 15000, postType: 'DELIVERY', phone: '0912345678', img: 'https://images.unsplash.com/photo-1512058564366-18510be2db19?auto=format&fit=crop&w=600&q=80'
      },
      {
        userId: 3, catId: catIds[1], locId: 1, // Thư viện
        title: 'Lấy hộ tệp tài liệu ở quán photo cổng chính mang lên Thư viện',
        desc: 'Mình đã in sẵn tập đề cương 50 trang ở quán photo Hải Vân cổng chính. Cần người lấy hộ mang lên phòng đọc Thư viện.',
        price: 10000, postType: 'DELIVERY', phone: '0987654321', img: 'https://images.unsplash.com/photo-1568667256549-094345857637?auto=format&fit=crop&w=600&q=80'
      },
      {
        userId: 1, catId: catIds[1], locId: 5, // KTX
        title: 'Nhờ lấy bưu phẩm Shopee trước cổng KTX Tòa C',
        desc: 'Shipper vừa gọi giao hàng nhưng mình đang học trên lớp. Bạn nào ở Tòa C ra cổng lấy giúp mình gói hàng nhỏ nhé, mình chuyển khoản tiền COD luôn.',
        price: 10000, postType: 'HELP', phone: '0923456789', img: 'https://images.unsplash.com/photo-1580674285054-bed31e145f59?auto=format&fit=crop&w=600&q=80'
      },
      {
        userId: 2, catId: catIds[0], locId: 6, // KTX B
        title: 'Cần ship 2 ly trà sữa phê la từ ngã tư về phòng B201',
        desc: 'Đang thèm trà sữa mà lười đi. Nhờ bạn nào tiện đường từ ngã tư ship về phòng B201 KTX. Thù lao hậu hĩnh.',
        price: 20000, postType: 'DELIVERY', phone: '0934567890', img: 'https://images.unsplash.com/photo-1556881286-fc6915169721?auto=format&fit=crop&w=600&q=80'
      },
      {
        userId: 4, catId: catIds[3], locId: 5, // KTX
        title: 'Tìm 2 bạn nam khỏe phụ bưng bê đồ chuyển phòng Tòa A sang Tòa B',
        desc: 'Mình có ít đồ đạc gồm 1 thùng sách, 1 quạt cây và chăn gối cần chuyển từ Tòa A sang Tòa B. Cần 2 bạn nam phụ mình một tay. Giá 50k/bạn.',
        price: 50000, postType: 'SERVICES', phone: '0945678901', img: 'https://images.unsplash.com/photo-1521199343940-20165be838d2?auto=format&fit=crop&w=600&q=80'
      },
      {
        userId: 3, catId: catIds[3], locId: 5, // KTX
        title: 'Nhờ mang quần áo xuống tiệm giặt sấy ở cổng phụ',
        desc: 'Mình bận đi làm thêm nên gom được túi quần áo cần giặt sấy. Bạn nào tiện đi qua cổng phụ mang qua tiệm cô Hoa giặt giúp mình nhé.',
        price: 15000, postType: 'HELP', phone: '0911223344', img: 'https://images.unsplash.com/photo-1610557892470-55d9e80c0bce?auto=format&fit=crop&w=600&q=80'
      }
    ];

    for (const post of postsData) {
      const insertPost = await pool.request()
        .input('UserID', sql.Int, post.userId)
        .input('ClassifiedCategoryID', sql.Int, post.catId)
        .input('LocationID', sql.Int, post.locId)
        .input('Title', sql.NVarChar(200), post.title)
        .input('Description', sql.NVarChar(sql.MAX), post.desc)
        .input('Price', sql.Decimal(12, 2), post.price)
        .input('PostType', sql.VarChar(30), post.postType)
        .input('ContactPhone', sql.VarChar(20), post.phone)
        .input('Status', sql.VarChar(30), 'APPROVED')
        .input('ApprovedBy', sql.Int, 1)
        .query(`
          INSERT INTO ClassifiedPosts (
            UserID, ClassifiedCategoryID, LocationID, Title, Description, Price,
            PostType, ContactPhone, Status, ApprovedBy, ApprovedAt, ViewCount, CreatedAt
          )
          OUTPUT INSERTED.PostID
          VALUES (
            @UserID, @ClassifiedCategoryID, @LocationID, @Title, @Description, @Price,
            @PostType, @ContactPhone, @Status, @ApprovedBy, SYSDATETIME(), 5, SYSDATETIME()
          )
        `);

      const newPostId = insertPost.recordset[0].PostID;
      await pool.request()
        .input('PostID', sql.Int, newPostId)
        .input('ImageURL', sql.VarChar(500), post.img)
        .query(`INSERT INTO ClassifiedImages (PostID, ImageURL, IsPrimary, CreatedAt) VALUES (@PostID, @ImageURL, 1, SYSDATETIME())`);
        
      console.log(`  + Đã thêm đơn giao việc: ${post.title}`);
    }

    console.log('✅ Đã hoàn tất! Hệ thống bây giờ chỉ chứa toàn đơn Nhờ Giao Việc / Nhờ Ship.');
    process.exit(0);
  } catch (error) {
    console.error('❌ Lỗi:', error);
    process.exit(1);
  }
}

resetAndSeed();
