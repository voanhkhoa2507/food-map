# Hướng dẫn bật thông báo Telegram (Miễn phí 100%)

Kiến trúc sử dụng một webhook trung gian (Google Apps Script hoặc Cloudflare Worker) để giữ bí mật `TELEGRAM_BOT_TOKEN` và `TELEGRAM_CHAT_ID`, không bao giờ để lộ token lên mã nguồn frontend công khai.

## Cách 1 (Khuyên dùng): Google Apps Script — Không cần thẻ ngân hàng

1. **Tạo Bot Telegram & lấy Token:**
   - Mở Telegram, nhắn tin cho `@BotFather`.
   - Gửi `/newbot`, đặt tên hiển thị (ví dụ `SolBia Maps Alert`) và username kết thúc bằng `bot` (ví dụ `solbia_maps_bot`).
   - Sao chép chuỗi **HTTP API Token** (`TELEGRAM_BOT_TOKEN`).
   - Nhấn nút **Start** (hoặc gửi `/start`) cho bot vừa tạo, hoặc thêm bot vào nhóm nhận thông báo.

2. **Lấy `TELEGRAM_CHAT_ID`:**
   - Nhắn `/start` hoặc 1 tin bất kỳ vào bot (hoặc vào nhóm có bot).
   - Mở trình duyệt truy cập:
     `https://api.telegram.org/bot<THAY_TOKEN_CUA_BAN>/getUpdates`
   - Tìm trường `"chat":{"id": ...}` để lấy con số ID (chat cá nhân là số dương, nhóm thường bắt đầu bằng dấu `-`).

3. **Triển khai Google Apps Script:**
   - Truy cập https://script.google.com -> **Dự án mới**.
   - Xóa code mặc định, dán toàn bộ nội dung file `google-apps-script.gs` vào và lưu lại.
   - Vào **Cài đặt dự án (biểu tượng bánh răng)** -> **Thuộc tính tập lệnh (Script Properties)** -> Thêm 2 dòng:
     - `TELEGRAM_BOT_TOKEN`: Token bot của bạn
     - `TELEGRAM_CHAT_ID`: Chat ID của bạn
   - Nhấn **Triển khai (Deploy)** -> **Tùy chọn triển khai mới (New deployment)** -> chọn loại **Ứng dụng web (Web app)**:
     - **Thực thi dưới tên (Execute as):** Tôi (`Me`)
     - **Ai có quyền truy cập (Who has access):** Bất kỳ ai (`Anyone`)
   - Xác nhận cấp quyền và sao chép URL dạng `https://script.google.com/macros/s/.../exec`.

4. **Gắn URL vào ứng dụng:**
   - **GitHub Pages:** Vào repo GitHub -> **Settings** -> **Secrets and variables** -> **Actions** -> thêm Repository Variable tên `VITE_TELEGRAM_WEBHOOK_URL` với giá trị là URL Web App vừa sao chép, rồi chạy lại workflow Deploy.
   - **Chạy local (`web/.env.local`):** Thêm dòng:
     ```env
     VITE_TELEGRAM_WEBHOOK_URL=https://script.google.com/macros/s/.../exec
     ```
   - Sau đó vào mục **Quản trị -> Phân quyền** trên web, bấm **Gửi tin nhắn thử Telegram** để kiểm tra ngay.

## Cách 2: Cloudflare Worker

Nếu muốn dùng Cloudflare Workers (gói Free 100.000 request/ngày):
1. Tạo Worker mới và dán nội dung `cloudflare-worker.js`.
2. Vào **Settings -> Variables and Secrets**, thêm 2 Secret là `TELEGRAM_BOT_TOKEN` và `TELEGRAM_CHAT_ID`.
3. Lấy URL `https://...workers.dev` gắn vào biến `VITE_TELEGRAM_WEBHOOK_URL`.
