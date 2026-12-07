# Bản đồ Ẩm thực & Du lịch Chi tiết (Huế & Mở rộng đa thành phố)

Ứng dụng bản đồ tương tác chính xác từng đoạn đường (road segments) dựa trên dữ liệu OpenStreetMap thực tế, kiến trúc tối ưu chi phí 0 đồng: **Static GIS trên GitHub Pages + MapLibre GL JS + Firebase Firestore/Auth (cho dữ liệu địa điểm)**.

## Cấu trúc dự án

- `gis/`: Pipeline Python trích xuất dữ liệu đường phố từ Geofabrik OSM PBF, cắt giao lộ thông minh, gộp đường đôi, kiểm chứng 5 khu vực và xuất dữ liệu gọn nhẹ cho Web.
- `web/`: Ứng dụng React + Vite + TypeScript + Tailwind CSS + MapLibre GL JS.
- `firestore.rules`: Quy tắc bảo mật Firebase Firestore (chỉ Admin UID được ghi dữ liệu).
- `.github/workflows/deploy.yml`: Tự động test, build và deploy lên GitHub Pages khi push lên nhánh `main`.

## 1. Chạy Pipeline GIS (Python 3.12)

```powershell
# Tải dữ liệu OSM Việt Nam (từ Geofabrik, ~320 MB, chỉ tải 1 lần)
d:\food-map\gis\.venv\Scripts\python.exe d:\food-map\gis\src\download_osm.py --city d:\food-map\gis\cities\hue.json

# Trích xuất & cắt đoạn đường cho Huế
d:\food-map\gis\.venv\Scripts\python.exe d:\food-map\gis\src\extract_segments.py --city d:\food-map\gis\cities\hue.json

# Sinh báo cáo kiểm chứng 5 khu vực
d:\food-map\gis\.venv\Scripts\python.exe d:\food-map\gis\src\audit_city.py --city d:\food-map\gis\cities\hue.json

# Xuất dữ liệu gọn nhẹ cho web app (web/public/gis/hue/)
d:\food-map\gis\.venv\Scripts\python.exe d:\food-map\gis\src\export_web_assets.py --city d:\food-map\gis\cities\hue.json
```

Để mở rộng sang thành phố khác (Đà Nẵng, Hội An, Hà Nội...), chỉ cần tạo file `gis/cities/<city>.json` mới và chạy lại 3 lệnh trên.

## 2. Chạy Web App cục bộ

```powershell
cd d:\food-map\web
npm install
npm test
npm run dev
```

## 3. Deploy lên GitHub Pages & Kết nối Firebase

1. Đẩy repository lên GitHub nhánh `main`.
2. Trong **GitHub Repo → Settings → Pages**, chọn Source là **GitHub Actions**.
3. Tạo project Firebase (gói **Spark miễn phí**, không cần thẻ thanh toán), bật **Authentication (Email/Password hoặc Google)** và **Firestore Database**.
4. Thêm các biến từ `web/.env.example` vào **GitHub Repo → Settings → Secrets and variables → Actions** (cho deploy) và vào `web/.env.local` (khi chạy local).
5. Thay `REPLACE_WITH_YOUR_ADMIN_UID` trong `firestore.rules` bằng UID tài khoản Firebase của bạn và publish rules trên Firebase Console.
