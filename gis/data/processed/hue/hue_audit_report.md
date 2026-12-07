# Báo cáo kiểm chứng dữ liệu GIS thực tế: Thành phố Huế

- **Nguồn dữ liệu:** Geofabrik OpenStreetMap (`vietnam-latest.osm.pbf`)
- **Phạm vi nội đô (BBox):** `[107.53, 16.425, 107.645, 16.505]`
- **Tổng số đường thô OSM chạm vùng:** `8,579` ways
- **Số ways giữ lại cho lớp tương tác:** `5,882` ways (đã loại `2,697` ways gồm lối đi bộ `footway`/`path`, bãi xe `parking_aisle`, đường nội bộ không tên)
- **Tổng số đoạn đường (`road_segments`) sau cắt giao lộ:** `12,322` đoạn
- **Số tuyến đường có tên duy nhất (`streets`):** `815` tuyến
- **Số cụm đường đôi đã gộp (`segment_group_id`):** `265` cụm

## 1. Phân bố cấp đường & tỷ lệ có tên

| Cấp đường (`highway`) | Số đoạn | Có tên | Tỷ lệ có tên | Độ dài trung vị (m) |
|---|---:|---:|---:|---:|
| `residential` | 8,949 | 3,029 | 33.8% | 65.8 m |
| `service` | 987 | 131 | 13.3% | 45.1 m |
| `tertiary` | 905 | 819 | 90.5% | 73.4 m |
| `secondary` | 683 | 637 | 93.3% | 76.0 m |
| `primary` | 434 | 429 | 98.8% | 95.2 m |
| `unclassified` | 120 | 17 | 14.2% | 84.7 m |
| `trunk` | 95 | 95 | 100.0% | 55.7 m |
| `primary_link` | 64 | 6 | 9.4% | 13.4 m |
| `secondary_link` | 31 | 0 | 0.0% | 36.5 m |
| `tertiary_link` | 31 | 0 | 0.0% | 13.3 m |
| `living_street` | 10 | 0 | 0.0% | 55.6 m |
| `trunk_link` | 7 | 0 | 0.0% | 11.1 m |
| `pedestrian` | 6 | 5 | 83.3% | 210.4 m |

### Phân bố chiều dài đoạn đường
- Min: `0.68 m` | P10: `21.33 m` | Trung vị: `64.19 m` | P90: `184.66 m` | Max: `2003.76 m`
- Số đoạn ngắn `< 25 m`: `1,536` (12.5%, chủ yếu tại vòng xoay/nút giao cắt hoặc nhánh nối làn đường đôi); đoạn `< 10 m`: `390`.

## 2. Kết quả kiểm chứng 5 khu vực đại diện tại Huế

| Khu vực kiểm chứng | Số đoạn | Có tên (%) | Đoạn kiệt/service | Đoạn thuộc đường đôi | Trung vị dài | Mục tiêu kiểm tra |
|---|---:|---:|---:|---:|---:|---|
| **Kinh thành & Đại Nội** | 1,125 | 582 (51.7%) | 336 | 33 | 57.71 m | Kiểm tra tách biệt đường giao thông vs lối đi bộ (footway) trong di tích |
| **Trung tâm phía Nam sông Hương** | 598 | 413 (69.1%) | 118 | 59 | 71.16 m | Kiểm tra gộp đường đôi (Lê Lợi, Hùng Vương, Hà Nội) và mật độ giao lộ |
| **Xung quanh cầu Trường Tiền** | 115 | 90 (78.3%) | 19 | 16 | 104.71 m | Kiểm tra giao cắt cầu, đường ven sông và ngã ba đầu cầu |
| **Khu phố ăn uống & cà phê (Phố Tây / Nguyễn Công Trứ)** | 309 | 229 (74.1%) | 56 | 29 | 70.68 m | Kiểm tra mật độ đoạn ngắn và chuẩn hóa tên đường phố ẩm thực |
| **Đường nhỏ & kiệt/hẻm (Chi Lăng / Bạch Đằng & Phan Bội Châu)** | 387 | 242 (62.5%) | 57 | 17 | 74.15 m | Đo tỷ lệ kiệt thiếu tên và đường residential/alley không tên |

## 3. Kiểm chứng 14 tuyến đường tiêu biểu tại Huế

| Tuyến đường | Raw OSM ways | Số đoạn sau cắt | Tổng dài (m) | Trung vị/đoạn (m) | Cụm đường đôi | Biến thể tên trên OSM |
|---|---:|---:|---:|---:|---:|---|
| Lê Lợi | 4 | 18 | 2,412 | 119.9 | 0 | Lê Lợi |
| Hùng Vương | 11 | 26 | 3,279 | 108.4 | 6 | Hùng Vương |
| Nguyễn Huệ | 2 | 18 | 2,060 | 96.0 | 0 | Nguyễn Huệ |
| Hà Nội | 3 | 15 | 1,750 | 81.9 | 5 | Hà Nội |
| Trần Hưng Đạo | 7 | 15 | 1,839 | 101.3 | 4 | Trần Hưng Đạo |
| Đinh Tiên Hoàng | 8 | 27 | 2,428 | 64.2 | 0 | Đinh Tiên Hoàng |
| Mai Thúc Loan | 4 | 10 | 794 | 70.1 | 0 | Mai Thúc Loan |
| Phạm Ngũ Lão | 1 | 1 | 215 | 214.9 | 0 | Phạm Ngũ Lão |
| Võ Thị Sáu | 1 | 3 | 483 | 114.8 | 0 | Võ Thị Sáu |
| Nguyễn Công Trứ | 1 | 5 | 488 | 86.9 | 0 | Nguyễn Công Trứ |
| Chi Lăng | 2 | 38 | 2,844 | 56.1 | 0 | Chi Lăng |
| Bạch Đằng | 4 | 16 | 2,121 | 103.1 | 0 | Bạch Đằng |
| Phan Bội Châu | 4 | 29 | 2,444 | 63.6 | 0 | Phan Bội Châu |
| Bùi Thị Xuân | 9 | 45 | 4,353 | 74.4 | 1 | Bùi Thị Xuân |

## 4. Kiểm chứng dữ liệu POI ăn uống & du lịch sẵn có trên OSM (toàn vùng nội đô)

- Tổng POI ăn uống / du lịch tìm thấy trên OSM: **846**
- Có tên (`name`): **610** (72.1%)
- Có tên đường (`addr:street`): **296** (35.0%)
- Có số nhà (`addr:housenumber`): **270** (31.9%)
- Có giờ mở cửa (`opening_hours`): **175** (20.7%)

> **Kết luận thực nghiệm:** Dữ liệu đường chính và trung tâm trên OSM rất tốt để làm lớp đường tương tác, nhưng dữ liệu địa chỉ & POI sẵn có trên OSM hoàn toàn không đủ tin cậy (hơn 65–70% thiếu số nhà). Do đó, hướng đi bắt buộc là tự nhập/xác minh tọa độ từng địa điểm trong Admin và liên kết trực tiếp với `road_segments`.

## 5. Vấn đề thực tế phát hiện & cách xử lý ở Giai đoạn 1

1. **Tên đường không đồng nhất trên OSM:** Phát hiện **10** tuyến đường vừa có đoạn ghi `"Đường X"`, vừa có đoạn ghi `"X"` (pipeline đã chuẩn hóa gộp chung vào 1 `street_id`).
2. **Tỷ lệ kiệt/đường dân sinh thiếu tên cao:** Đường `residential` và `service/alley` có nhiều đoạn chưa được đặt tên trên OSM → trong Giai đoạn 1 sẽ hỗ trợ trường `display_name_override` để bạn đặt tên kiệt (VD: *Kiệt 42 Nguyễn Công Trứ*) và cơ chế `alley_access` gắn quán trong kiệt vào đường chính đầu kiệt.
3. **Đoạn siêu ngắn tại nút giao:** Một số đoạn `< 25 m` xuất hiện tại các vòng xoay (như ngã 6 Hùng Vương) hoặc đoạn nối 2 chiều đường đôi → giữ nguyên hình học thật nhưng ưu tiên gộp `segment_group_id` và tăng bán kính hit-test khi bấm.
