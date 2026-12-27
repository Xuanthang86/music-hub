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

## Phát nền, màn hình khóa và Picture-in-Picture

- Với bài hát dùng URL audio HTTPS trực tiếp, trình phát HTML5 Audio cập nhật Media Session metadata, trạng thái phát, vị trí và các lệnh play/pause/stop/previous/next/seek để trình duyệt/OS tương thích có thể hiển thị điều khiển trên màn hình khóa và tai nghe.
- Khi trang chuyển nền, Music Hub chỉ lưu vị trí phát, không tự dừng audio. Khi hệ điều hành/trình duyệt phát tín hiệu pause do cuộc gọi hoặc ứng dụng khác chiếm âm thanh, Music Hub không tự gọi play để phát lại; người nghe phải chủ động bấm Phát.
- Video YouTube tiếp tục phát bằng YouTube IFrame Player chính thức. IFrame được cấp quyền Picture-in-Picture để trình duyệt/OS có thể cung cấp điều khiển PiP nếu thiết bị, trình duyệt, video và chính sách nhúng hỗ trợ. Music Hub không thể ép YouTube luôn cho phép PiP hoặc phát nền.
- PiP video HTML5/luồng video trực tiếp và native background service/audio focus chưa được triển khai trong bản web này. Muốn đảm bảo hành vi native đồng nhất cần tích hợp Android MediaSession/AudioFocus và iOS AVAudioSession/AVPlayer trong ứng dụng native; iOS cần macOS + Xcode để build, ký và kiểm thử.
- Không trích xuất audio/video từ YouTube hoặc TikTok. URL audio/video trực tiếp chỉ được nhập khi có quyền khai thác và nguồn cho phép streaming.
- Không cần R2, dịch vụ CDN/media trả phí hay thay đổi dữ liệu D1 cho các cập nhật phát nền/PiP ở trên.

## Kiểm tra trên thiết bị

1. Mở Music Hub bằng HTTPS trên Chrome Android hoặc Safari iOS.
2. Phát một bài có URL audio HTTPS trực tiếp, khóa màn hình và kiểm tra điều khiển media của hệ điều hành.
3. Khi đang phát, phát âm thanh từ ứng dụng khác hoặc mô phỏng cuộc gọi; xác nhận Music Hub dừng/được hệ điều hành tạm dừng và không tự phát lại sau gián đoạn.
4. Với video YouTube, mở menu trình phát và kiểm tra PiP nếu thiết bị và YouTube cho phép. Nếu không có mục PiP, đó là giới hạn của nguồn nhúng/trình duyệt, không phải chế độ PiP do Music Hub kiểm soát.

