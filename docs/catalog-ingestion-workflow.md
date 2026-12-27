# Music Hub — Quy trình cập nhật danh mục âm nhạc liên tục

## Mục tiêu

Tự động phát hiện nội dung mới từ kênh nghệ sĩ, hãng phát hành và nguồn cho phép nhúng; đưa nội dung vào hàng chờ để quản trị viên xác minh trước khi xuất bản. Music Hub chỉ lưu metadata và liên kết nhúng, không tải xuống, trích xuất hoặc lưu trữ bản ghi âm/video từ nền tảng bên ngoài.

## 1. Phân loại nguồn

Mỗi nguồn phải được đăng ký và xác minh trước khi theo dõi:

- **Nghệ sĩ/Official Artist Channel:** kênh do nghệ sĩ hoặc đơn vị đại diện xác nhận.
- **Hãng phát hành/nhãn thu âm:** kênh chính thức của hãng, nhà phân phối hoặc đơn vị nắm quyền.
- **Nguồn nhúng được phép:** website/feed có điều khoản cho phép nhúng hoặc nội dung có embed chính thức đang bật.

Thông tin tối thiểu: tên nguồn, loại nguồn, website/kênh chính thức, người/đơn vị sở hữu, bằng chứng xác minh, phạm vi nội dung được phép dùng, ngày kiểm tra gần nhất và trạng thái hoạt động.

Không xem việc video có nút Embed là bằng chứng duy nhất về quyền khai thác. Mọi khiếu nại bản quyền phải được ưu tiên xử lý.

## 2. Luồng cập nhật

1. **Thu thập:** bộ lập lịch kiểm tra feed/API công khai của các nguồn đã được duyệt. Với YouTube, ưu tiên feed chính thức nếu hoạt động; có thể dùng YouTube Data API khi được cấu hình. Không thu thập bằng cách tải video/audio.
2. **Chuẩn hóa:** lấy tiêu đề, video ID/URL, tên kênh, ngày đăng, thumbnail và mô tả công khai. Gắn nghệ sĩ/nhãn phát hành theo nguồn đã đăng ký.
3. **Khử trùng lặp:** kiểm tra video ID, URL chuẩn hóa và bản ghi hiện có trong D1. Một video chỉ có một bản ghi.
4. **Kiểm tra khả năng nhúng:** xác minh URL đúng nền tảng, video còn truy cập được và embed không bị chủ kênh tắt. Nếu không kiểm tra được, giữ trạng thái chờ.
5. **Đưa vào hàng chờ:** mặc định `published=0`, `rights_status=pending`, `ai_status=needs_review`. Không tự động xuất bản.
6. **Quản trị viên duyệt:** kiểm tra đúng nghệ sĩ, tên bài, nguồn đăng, bằng chứng quyền/ủy quyền, điều khoản nhúng và trạng thái nội dung AI. Chỉ khi đủ căn cứ mới đánh dấu quyền đã xác minh và xuất bản.
7. **Theo dõi sau xuất bản:** kiểm tra định kỳ liên kết nhúng, video bị xóa/chặn, thay đổi quyền nhúng và báo cáo bản quyền. Nội dung vi phạm hoặc không còn khả dụng được ẩn/chuyển duyệt, không thay thế bằng nguồn không rõ quyền.
8. **Ghi nhật ký:** lưu thời điểm chạy, nguồn đã kiểm tra, số ứng viên mới, số trùng lặp, lỗi feed và kết quả xử lý.

## 3. Lịch vận hành miễn phí

Dùng Cloudflare Workers Cron Trigger kết hợp D1 hiện có, không cần máy chủ riêng, R2 hay dịch vụ trả phí. Lịch khuyến nghị 4 lần/ngày theo giờ Việt Nam: 00:00, 06:00, 12:00 và 18:00 (UTC cron tương ứng: `0 23,5,11,17 * * *`).

Mỗi lần chạy giới hạn số nguồn và số bản ghi xử lý để không vượt hạn mức miễn phí. Nếu feed lỗi, ghi nhận lỗi và thử lại ở chu kỳ sau; không xóa dữ liệu đã có. Không tạo nhiều Cron Trigger nếu chỉ cần một lịch đồng bộ.

## 4. Nguồn và cách tích hợp

| Nguồn | Cách cập nhật | Tự động hóa |
|---|---|---|
| Kênh YouTube nghệ sĩ/nhãn phát hành | Feed công khai hoặc YouTube Data API | Có điều kiện; cần kiểm tra feed/API còn hoạt động |
| Website hãng phát hành | RSS/Atom hoặc API công khai do hãng cung cấp | Có nếu nguồn có feed/API ổn định |
| TikTok | URL/video embed chính thức do quản trị viên gửi hoặc nguồn/API được cấp phép | Không tự quét/tải video; tiếp nhận thủ công hoặc tích hợp API được cấp quyền |
| Nguồn khác | RSS/Atom/API và điều khoản nhúng rõ ràng | Chỉ bật sau khi kiểm tra tương thích và quyền sử dụng |

**Lưu ý YouTube:** tài liệu và nguồn cộng đồng hiện có thông tin không nhất quán về độ ổn định của endpoint RSS. Vì vậy, không được coi RSS là nguồn đảm bảo duy nhất. Bộ đồng bộ cần ghi nhận lỗi, hỗ trợ cấu hình API chính thức hoặc quy trình thêm liên kết thủ công. Không dùng dịch vụ trung gian thu thập không rõ điều khoản.

## 5. Trạng thái dữ liệu

- `discovered`: vừa phát hiện, chưa kiểm tra.
- `pending_review`: đã nhập vào D1, chờ quản trị viên duyệt.
- `approved`: đủ căn cứ quyền và thông tin, được phép xuất bản.
- `rejected`: không đủ căn cứ hoặc nguồn không phù hợp.
- `unavailable`: video bị xóa, chặn khu vực hoặc tắt nhúng.
- `copyright_hold`: có khiếu nại hoặc yêu cầu tạm ẩn.

Không tự động chuyển từ `discovered`/`pending_review` sang `approved`.

## 6. Nguyên tắc an toàn và chi phí

- Giữ nguyên D1 hiện tại; mọi thay đổi schema phải là migration bổ sung, không DROP/RECREATE.
- Không sử dụng R2 để lưu nội dung lấy từ YouTube/TikTok.
- Không tải xuống, tách âm thanh, proxy luồng phát hoặc bỏ quảng cáo/giới hạn của nền tảng.
- Chỉ dùng embed chính thức; tuân thủ điều khoản của từng nền tảng.
- Không tự động xuất bản nội dung khi chưa xác minh quyền.
- Lưu nguồn gốc, attribution, thời điểm phát hiện, trạng thái kiểm duyệt và lịch sử thay đổi để truy vết.
- Giới hạn số lần gọi nguồn, timeout, kích thước phản hồi và số ứng viên mỗi chu kỳ.

## 7. Tiêu chí nghiệm thu

- Một nguồn có thể bật/tắt theo dõi mà không ảnh hưởng nguồn khác.
- Chạy đồng bộ lặp lại không tạo bản ghi trùng.
- Ứng viên mới luôn ở trạng thái chưa xuất bản.
- Quản trị viên xem được nguồn, liên kết gốc, thời điểm phát hiện và lý do chờ duyệt.
- Feed lỗi không làm Worker lỗi toàn bộ hoặc làm mất dữ liệu cũ.
- Video không còn nhúng được có thể được phát hiện và đưa về trạng thái cần xử lý.
- Không phát sinh dịch vụ trả phí hoặc kho lưu trữ media mới.


## 8. Mở rộng nhập kho toàn bộ video công khai của kênh

Khi có `YOUTUBE_API_KEY`, bộ đồng bộ dùng YouTube Data API để đọc uploads playlist của từng kênh và phân trang ngược về kho video công khai. Mỗi chu kỳ xử lý tối đa 3 trang × 50 video/kênh (tối đa 150 metadata ứng viên); token trang được lưu trong D1 để tiếp tục ở chu kỳ sau. Khi hết trang, con trỏ quay về đầu để tiếp tục cập nhật video mới. Không gọi `search.list`, không tải media.

YouTube Data API có hạn mức mặc định 10.000 quota units/ngày cho nhóm phương thức thông thường; `channels.list` và `playlistItems.list` có chi phí 1 unit/lần gọi theo tài liệu Google. Hạn mức có thể thay đổi và phải theo dõi trong Google Cloud Console. Không bật dịch vụ thanh toán hoặc dịch vụ trả phí chỉ để chạy tính năng này.

### Cấu hình khóa API (tùy chọn nhưng cần để quét kho lưu trữ cũ)

1. Tạo Google Cloud project và bật **YouTube Data API v3**.
2. Tạo API key, giới hạn API key chỉ được dùng với YouTube Data API v3.
3. Trong Cloudflare Dashboard, mở Worker `music-hub` → Settings → Variables and Secrets.
4. Thêm secret tên `YOUTUBE_API_KEY` và dán khóa; không ghi khóa vào GitHub, mã nguồn hoặc giao diện Admin.
5. Deploy Worker mới. Không cần thay đổi D1 hoặc nhập khóa vào website.

Nếu không cấu hình khóa API, hệ thống chỉ dùng YouTube Atom feed công khai (thường chỉ trả về các video mới gần đây), không thể backfill toàn bộ kho cũ của kênh.

### Kênh khởi tạo

- Sơn Tùng M-TP Official Artist Channel.
- HIEUTHUHAI Official Artist Channel.
- Phương Mỹ Chi Official Artist Channel.
- Trúc Nhân Official Artist Channel.
- Warner Music Vietnam.
- VIEENT Music.
- Universal Music Vietnam.

Các kênh khởi tạo là điểm bắt đầu, không phải toàn bộ hệ sinh thái. Có thể thêm kênh nghệ sĩ/hãng phát hành khác tại Admin → Cập nhật kho nhạc, sau khi kiểm tra đúng Channel ID và nguồn sở hữu. Nội dung của kênh có thể gồm vlog, hậu trường hoặc nội dung không phải ca khúc; quản trị viên phải lọc trước khi nhập.

## 9. Nội dung mẫu được yêu cầu

Bài **Thành Đô — GUrbane** được đưa vào danh sách ứng viên từ video do ZuongZero Entertainment phát hành: https://www.youtube.com/watch?v=GyZQVegGqD0. Ứng viên ở trạng thái chờ duyệt, không tự động công khai. Bản remix TikTok hoặc bản re-upload chỉ được nhập khi có nguồn đăng tải/ủy quyền phù hợp.
