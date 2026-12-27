# Music Hub

## Triển khai không phụ thuộc Cloudflare R2

MUSIC HUB sử dụng Cloudflare Workers cho API/frontend tĩnh và Cloudflare D1 (binding `DB`) cho tài khoản, danh mục, bài hát, playlist, lịch sử nghe và dữ liệu quản trị. Nội dung nghe nhìn sử dụng trình phát nhúng chính thức của nguồn phát; ảnh bìa/nghệ sĩ/album dùng URL HTTPS hoặc thumbnail YouTube.

Không cần tạo R2 bucket, không tải tệp media lên Worker và không cần migration xóa dữ liệu.

## Bảo toàn dữ liệu hiện có

Các bảng D1 và các trường `r2_key`, `cover_key`, `avatar_key` được giữ nguyên. Các bản ghi cũ không bị xóa. Những tệp audio/ảnh từng lưu trong R2 không thể phát/tải nếu R2 không còn được cấu hình; quản trị viên có thể cập nhật bài hát cũ bằng URL YouTube, thay ảnh bằng URL HTTPS. ID bài hát, tài khoản, playlist, lượt nghe, lịch sử và quan hệ dữ liệu không bị thay đổi.

## Cấu hình Cloudflare Dashboard

1. Giữ nguyên D1 hiện tại tên `music-hub-db`; tuyệt đối không xóa hoặc tạo lại database.
2. Trong Worker `music-hub`, cấu hình D1 binding tên chính xác `DB` trỏ tới database hiện tại.
3. Không tạo R2 bucket và không khai báo R2 binding.
4. Giữ tài khoản ở gói Free; không nâng cấp gói hoặc bật dịch vụ trả phí.
5. Build command: `bun run build`.
6. Deploy command: `npx wrangler deploy`.
7. Production branch: `main`.

## Nội dung và quyền sử dụng

Chỉ thêm video được phép nhúng và nội dung mà nền tảng có quyền giới thiệu/phát. Việc nhúng video không tự động cấp quyền khai thác bản quyền. Chủ sở hữu có thể tắt chức năng nhúng đối với video của họ.

## Build

`bun run build` chạy TypeScript kiểm tra kiểu (`tsc --noEmit`).
