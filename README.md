# Music Hub (bản lõi)
## Triển khai
1. `npm i -D wrangler && npx wrangler login`
2. `npx wrangler d1 create music-hub`, dán database_id vào wrangler.jsonc.
3. `npx wrangler r2 bucket create music-hub-audio`
4. `npx wrangler d1 migrations apply music-hub --remote`
5. `npx wrangler deploy`
6. Admin đầu tiên: đăng ký trên web, rồi `npx wrangler d1 execute music-hub --remote --command "UPDATE users SET role='admin' WHERE email='ban@example.com'"`

Chạy thử: thay `--remote` bằng `--local`, rồi `npx wrangler dev`.
## Vận hành
- Thêm nhạc: Tài khoản > Tải nhạc lên. Bài chỉ công khai sau khi duyệt đủ quyền và xác nhận người làm.
- Duyệt: mở nguồn và giấy phép, kiểm tra quyền lưu trữ, phân phối, phát trực tuyến; tìm khai báo AI; ghi bằng chứng. Tranh chấp: "Từ chối / gỡ".
- Sao lưu: `npx wrangler d1 export music-hub --remote --output backup.sql`; giữ bản gốc các file nhạc (tên trong R2 là SHA-256).
- Khôi phục: chạy `d1 execute --file backup.sql` trên database trống, tải lại file vào R2 đúng tên.
## Chi phí
R2 cần thêm phương thức thanh toán và TÍNH PHÍ khi vượt hạn mức. Mã chỉ chặn dung lượng ở 9 GB, không chặn số thao tác. Theo dõi mục Billing.
## API (/api)
register, login, logout, me, songs?q&page, audio/:id, favorites[/:id], history[/:id], admin/songs, admin/review/:id
## Chưa có
React; trang album; ảnh bìa; mô tả và sao chép playlist; adapter nguồn tự động; phát hiện AI bằng phân tích âm thanh; kéo thả hàng đợi; đồng bộ cài đặt và vị trí nghe; dọn bảng rate_limits; tiếng Anh; sửa metadata, quản lý người dùng, báo cáo bản quyền, dashboard, audit log; sitemap/SEO đầy đủ; unit test.
